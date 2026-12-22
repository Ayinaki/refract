import java.io.InputStream;
import java.lang.classfile.Attributes;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.CodeElement;
import java.lang.classfile.CodeModel;
import java.lang.classfile.Instruction;
import java.lang.classfile.MethodModel;
import java.lang.classfile.Opcode;
import java.lang.classfile.instruction.ConstantInstruction;
import java.lang.classfile.instruction.FieldInstruction;
import java.lang.classfile.instruction.InvokeDynamicInstruction;
import java.lang.classfile.instruction.InvokeInstruction;
import java.lang.classfile.instruction.NewObjectInstruction;
import java.lang.constant.ClassDesc;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;

/**
 * Reads the numbers a Minecraft version puts on the wire without a name: the order of every enum's
 * constants, and the order in which each entity class registers its synched data.
 *
 *     java Facts.java <jar> <mappings.txt or -> <out.json>
 *
 * It parses class files and runs nothing. Enum constants carry their source names in every jar,
 * obfuscated or not, because Enum.name() needs them; class and field names are translated back
 * through Mojang's published mappings when given (1.14.4 on; 26.1 on needs none).
 */
public final class Facts {
  private static final Map<String, String> CLASSES = new HashMap<>();
  private static final Map<String, String> FIELDS = new HashMap<>();

  private static String named(String internal) {
    return CLASSES.getOrDefault(internal, internal);
  }

  private static String field(String owner, String name) {
    return FIELDS.getOrDefault(owner + "." + name, name);
  }

  private static void readMappings(Path file) throws Exception {
    String owner = null;
    for (String line : Files.readAllLines(file)) {
      if (line.startsWith("#") || line.isBlank()) continue;
      int arrow = line.indexOf(" -> ");
      if (arrow < 0) continue;
      if (!line.startsWith(" ")) {
        owner = line.substring(arrow + 4, line.length() - 1).replace('.', '/');
        CLASSES.put(owner, line.substring(0, arrow).replace('.', '/'));
      } else if (!line.contains("(")) {
        String[] parts = line.trim().split(" ");
        FIELDS.put(owner + "." + parts[parts.length - 1], parts[1]);
      }
    }
  }

  private static final class Open {
    final String type;
    final List<Object> args = new ArrayList<>();
    Open(String type) { this.type = type; }
  }

  private static String q(Object v) {
    if (v instanceof Number) return String.valueOf(v);
    StringBuilder s = new StringBuilder("\"");
    for (char c : String.valueOf(v).toCharArray()) {
      if (c == '"' || c == '\\') s.append('\\').append(c);
      else if (c < 32 || c > 126) s.append(String.format("\\u%04x", (int) c));
      else s.append(c);
    }
    return s.append('"').toString();
  }

  private static String list(List<?> values) {
    List<String> out = new ArrayList<>();
    for (Object v : values) out.add(q(v));
    return "[" + String.join(",", out) + "]";
  }

  private static String internal(ClassDesc d) {
    String s = d.descriptorString();
    return s.startsWith("L") ? s.substring(1, s.length() - 1) : s;
  }

  public static void main(String[] args) throws Exception {
    if (!args[1].equals("-")) readMappings(Path.of(args[1]));
    Map<String, ClassModel> classes = new TreeMap<>();
    try (ZipFile zip = new ZipFile(args[0])) {
      for (ZipEntry e : java.util.Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class")) continue;
        // Bundled libraries of the older jars. The game's classes are net/minecraft or unpackaged.
        if (n.contains("/") && !n.startsWith("net/minecraft/") && !n.startsWith("com/mojang/")) continue;
        try (InputStream in = zip.getInputStream(e)) {
          ClassModel m = ClassFile.of().parse(in.readAllBytes());
          classes.put(m.thisClass().asInternalName(), m);
        }
      }
    }

    List<String> enums = new ArrayList<>();
    List<String> synched = new ArrayList<>();
    List<String> reads = new ArrayList<>();
    List<String> constants = new ArrayList<>();
    TreeMap<String, String> entities = new TreeMap<>();
    findTypes(classes);
    String define = findDefine(classes);
    for (ClassModel c : classes.values()) {
      String self = c.thisClass().asInternalName();
      String parent = c.superclass().map(s -> s.asInternalName()).orElse("");
      if (parent.equals("java/lang/Enum")) enums.add(readEnum(classes, c, self));
      List<String> data = readSynched(c, self);
      Map<String, String> defaults = data.isEmpty() ? Map.of() : readDefaults(c, self, define);
      List<String> old = define == null ? readWatched(c) : List.of();
      if (!old.isEmpty()) {
        synched.add("{\"class\":" + q(self) + ",\"id\":" + q(self) + ",\"parent\":" + q(parent) + ",\"watched\":[" + String.join(",", old) + "]}");
      } else if (!data.isEmpty()) {
        synched.add("{\"class\":" + q(named(self)) + ",\"id\":" + q(self) + ",\"parent\":" + q(parent)
            + ",\"parentName\":" + q(named(parent)) + ",\"data\":[" + String.join(",", data) + "],\"defaults\":{"
            + defaults.entrySet().stream().map(e -> q(e.getKey()) + ":" + q(e.getValue())).collect(java.util.stream.Collectors.joining(",")) + "}}");
      } else {
        synched.add("{\"class\":" + q(named(self)) + ",\"id\":" + q(self) + ",\"parent\":" + q(parent) + "}");
      }
      readEnumReads(c, self, reads);
      readEntityTypes(classes, c, self, entities);
      String numbers = readNumbers(c, self);
      if (!numbers.isEmpty()) constants.add("{\"class\":" + q(named(self)) + ",\"values\":{" + numbers + "}}");
    }
    Files.writeString(Path.of(args[2]), "{\"enums\":[\n" + String.join(",\n", enums) + "],\n\"classes\":[\n"
        + String.join(",\n", synched) + "],\n\"reads\":[\n" + String.join(",\n", reads) + "],\n\"constants\":[\n"
        + String.join(",\n", constants) + "],\n\"serializers\":" + list(readSerializers(classes)) + ",\n\"entities\":{" + entities.entrySet().stream()
        .map(e -> q(e.getKey()) + ":" + q(e.getValue())).collect(java.util.stream.Collectors.joining(",")) + "}}\n");
  }

  /** The types of synched data in the order they are registered, which numbers them. */
  private static List<String> readSerializers(Map<String, ClassModel> classes) {
    Map<String, Integer> holders = new HashMap<>();
    for (ClassModel c : classes.values()) {
      for (String s : readSynched(c, c.thisClass().asInternalName())) {
        holders.merge(s.substring(s.indexOf("\"id\":") + 6, s.lastIndexOf('"')), 1, Integer::sum);
      }
    }
    String holder = holders.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(null);
    List<String> out = new ArrayList<>();
    if (holder == null) return out;
    FieldInstruction last = null;
    for (CodeElement e : initializer(classes.get(holder))) {
      if (!(e instanceof Instruction)) continue;
      if (e instanceof FieldInstruction f && f.opcode() == Opcode.GETSTATIC) { last = f; continue; }
      if (last != null && e instanceof InvokeInstruction i && i.opcode() == Opcode.INVOKESTATIC && i.type().stringValue().endsWith(";)V")) {
        out.add(field(holder, last.name().stringValue()));
      }
      last = null;
    }
    return out;
  }

  /** The class of every entity type: each `register("name", Builder.of(X::new, ...))`. */
  private static void readEntityTypes(Map<String, ClassModel> classes, ClassModel c, String self, Map<String, String> out) {
    CodeModel code = initializer(c);
    if (code == null) return;
    // From 26.2 the names are keys in a class of their own, called like the names.
    boolean keys = named(self).endsWith("/EntityTypes");
    java.util.Set<String> names = new java.util.HashSet<>();
    for (CodeElement e : code) if (e instanceof ConstantInstruction k && k.constantValue() instanceof String s) names.add(s);
    if (!keys && (!names.contains("creeper") || !names.contains("snowball") || !names.contains("area_effect_cloud") || names.contains("bedrock"))) return;
    String name = null;
    for (CodeElement e : code) {
      if (e instanceof ConstantInstruction k && k.constantValue() instanceof String s) name = s;
      if (keys && e instanceof FieldInstruction f && f.owner().asInternalName().endsWith("/EntityTypeIds")) {
        name = f.name().stringValue().toLowerCase(java.util.Locale.ROOT);
      }
      if (name == null || out.containsKey(name)) continue;
      String made = null;
      if (e instanceof InvokeDynamicInstruction d) made = madeBy(classes, c, d, 0);
      else if (e instanceof InvokeInstruction i && i.opcode() == Opcode.INVOKESTATIC && i.owner().asInternalName().equals(self)) {
        made = madeIn(classes, c, i.name().stringValue(), i.type().stringValue(), 0);
      }
      if (made != null && isEntity(classes, made)) out.put(name, named(made));
    }
  }

  // The class an `X::new` or a lambda around one makes.
  private static String madeBy(Map<String, ClassModel> classes, ClassModel c, InvokeDynamicInstruction d, int depth) {
    for (var a : d.bootstrapArgs()) {
      if (!(a instanceof java.lang.constant.DirectMethodHandleDesc h)) continue;
      if (h.kind() == java.lang.constant.DirectMethodHandleDesc.Kind.CONSTRUCTOR) return internal(h.owner());
      if (internal(h.owner()).equals(c.thisClass().asInternalName())) return madeIn(classes, c, h.methodName(), h.lookupDescriptor(), depth + 1);
    }
    return null;
  }

  private static String madeIn(Map<String, ClassModel> classes, ClassModel c, String method, String type, int depth) {
    if (depth > 3) return null;
    for (MethodModel m : c.methods()) {
      if (!m.methodName().equalsString(method) || !m.methodType().equalsString(type)) continue;
      CodeModel code = m.code().orElse(null);
      if (code == null) return null;
      for (CodeElement e : code) {
        if (e instanceof NewObjectInstruction n && isEntity(classes, n.className().asInternalName())) return n.className().asInternalName();
        if (e instanceof InvokeDynamicInstruction d) {
          String made = madeBy(classes, c, d, depth + 1);
          if (made != null) return made;
        }
      }
    }
    return null;
  }

  // Whether a class or one above it has synched data.
  private static boolean isEntity(Map<String, ClassModel> classes, String name) {
    for (ClassModel c = classes.get(name); c != null; c = c.superclass().map(s -> classes.get(s.asInternalName())).orElse(null)) {
      if (!readSynched(c, c.thisClass().asInternalName()).isEmpty()) return true;
    }
    return false;
  }

  /**
   * The named whole numbers of a packet or event class: `static final int NAME = n`, and
   * `static final Type NAME = new Type(n)` as the game event packet writes them. Mojang's mappings
   * have the names from 1.17 on; before that the compiler left nothing behind.
   */
  private static String readNumbers(ClassModel c, String self) {
    String name = named(self);
    if (!name.matches(".*/(LevelEvent|EntityEvent|network/protocol/.*Packet)")) return "";
    List<String> out = new ArrayList<>();
    for (var f : c.fields()) {
      var value = f.findAttribute(Attributes.constantValue());
      if (value.isPresent() && value.get().constant().constantValue() instanceof Integer n) {
        out.add(q(field(self, f.fieldName().stringValue())) + ":" + n);
      }
    }
    CodeModel code = initializer(c);
    if (code == null) return String.join(",", out);
    Integer last = null;
    boolean made = false;
    for (CodeElement e : code) {
      if (!(e instanceof Instruction)) continue;
      if (e instanceof ConstantInstruction k && k.constantValue() instanceof Integer n) last = n;
      else if (e instanceof InvokeInstruction i && i.name().equalsString("<init>") && i.type().equalsString("(I)V")) made = last != null;
      else if (made && e instanceof FieldInstruction f && f.opcode() == Opcode.PUTSTATIC) {
        out.add(q(field(self, f.name().stringValue())) + ":" + last);
        made = false;
        last = null;
      }
    }
    return String.join(",", out);
  }

  private static CodeModel initializer(ClassModel c) {
    for (MethodModel m : c.methods()) {
      if (m.methodName().equalsString("<clinit>")) return m.code().orElse(null);
    }
    return null;
  }

  private static String readEnum(Map<String, ClassModel> classes, ClassModel c, String self) {
    TreeMap<Integer, String> constants = new TreeMap<>();
    boolean streamCodec = false;
    for (var f : c.fields()) {
      String t = named(internal(f.fieldTypeSymbol()));
      if (t.endsWith("/StreamCodec")) streamCodec = true;
    }
    CodeModel code = initializer(c);
    if (code != null) {
      Deque<Open> stack = new ArrayDeque<>();
      for (CodeElement e : code) {
        if (!(e instanceof Instruction)) continue;
        switch (e) {
          case NewObjectInstruction n -> stack.push(new Open(n.className().asInternalName()));
          case ConstantInstruction k -> {
            if (!stack.isEmpty()) {
              Object v = k.constantValue();
              if (v instanceof ClassDesc d) v = "class " + named(internal(d));
              if (v instanceof Number || v instanceof String) stack.peek().args.add(v);
            }
          }
          case InvokeInstruction i when i.opcode() == Opcode.INVOKESPECIAL && i.name().equalsString("<init>") -> {
            String owner = i.owner().asInternalName();
            while (!stack.isEmpty()) {
              Open done = stack.pop();
              if (!done.type.equals(owner)) continue;
              ClassModel type = classes.get(owner);
              boolean ours = owner.equals(self)
                  || type != null && type.superclass().map(s -> s.asInternalName().equals(self)).orElse(false);
              if (ours && done.args.size() >= 2 && done.args.get(0) instanceof String name
                  && done.args.get(1) instanceof Integer ordinal) {
                constants.put(ordinal, "{\"name\":" + q(name) + ",\"args\":" + list(done.args.subList(2, done.args.size())) + "}");
              }
              break;
            }
          }
          default -> { }
        }
      }
    }
    boolean dense = constants.isEmpty() || constants.lastKey() == constants.size() - 1;
    return "{\"class\":" + q(named(self)) + ",\"id\":" + q(self) + ",\"streamCodec\":" + streamCodec
        + ",\"dense\":" + dense + ",\"constants\":[" + String.join(",", constants.values()) + "]}";
  }

  private static String target(InvokeInstruction i) {
    return i.owner().asInternalName() + "." + i.name().stringValue() + i.type().stringValue();
  }

  /**
   * The method that defines one synched value with its default. It is found by its use, as only
   * from 26.1 on it has a name: a class with several values defines them all in one method.
   */
  private static String findDefine(Map<String, ClassModel> classes) {
    Map<String, Integer> votes = new HashMap<>();
    for (ClassModel c : classes.values()) {
      String self = c.thisClass().asInternalName();
      int size = readSynched(c, self).size();
      if (size < 3) continue;
      for (MethodModel m : c.methods()) {
        Map<String, Integer> calls = new HashMap<>();
        for (Defined d : defined(m, self)) calls.merge(d.target, 1, Integer::sum);
        for (var e : calls.entrySet()) if (e.getValue() == size) votes.merge(e.getKey(), 1, Integer::sum);
      }
    }
    return votes.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(null);
  }

  private record Defined(String field, String value, String target) { }

  // Every call that takes one of the class's own accessors and a value.
  private static List<Defined> defined(MethodModel m, String self) {
    List<Defined> out = new ArrayList<>();
    CodeModel code = m.code().orElse(null);
    if (code == null) return out;
    String field = null;
    List<String> value = new ArrayList<>();
    for (CodeElement e : code) {
      if (!(e instanceof Instruction)) continue;
      if (e instanceof FieldInstruction f && f.opcode() == Opcode.GETSTATIC && f.owner().asInternalName().equals(self)
          && f.type().stringValue().startsWith("L") && named(internal(f.typeSymbol())).equals(accessor)) {
        field = f.name().stringValue();
        value.clear();
      } else if (field != null && e instanceof InvokeInstruction i && i.type().stringValue().contains(";Ljava/lang/Object;)")) {
        out.add(new Defined(field(self, field), String.join(" ", value), target(i)));
        field = null;
      } else if (field != null) {
        value.add(told(e));
      }
    }
    return out;
  }

  private static String accessor = "";

  // The class an entity's values are declared with (1.9 on), and the one that keeps them in 1.8.
  private static void findTypes(Map<String, ClassModel> classes) {
    for (ClassModel c : classes.values()) {
      List<String> data = readSynched(c, c.thisClass().asInternalName());
      if (data.isEmpty()) continue;
      for (var f : c.fields()) {
        if (data.get(0).startsWith("{\"field\":" + q(field(c.thisClass().asInternalName(), f.fieldName().stringValue())) + ",")) {
          accessor = named(internal(f.fieldTypeSymbol()));
          return;
        }
      }
    }
    for (ClassModel c : classes.values()) {
      for (var entry : c.constantPool()) {
        if (entry instanceof java.lang.classfile.constantpool.StringEntry s && s.stringValue().startsWith("Data value id is too big")) {
          watcher = c.thisClass().asInternalName();
        }
      }
    }
  }

  // One instruction of an expression for a default, as short as it can be told apart.
  private static String told(CodeElement e) {
    return switch (e) {
      case ConstantInstruction k -> k.constantValue() instanceof ClassDesc d ? named(internal(d)) : String.valueOf(k.constantValue());
      case FieldInstruction f -> {
        String owner = named(f.owner().asInternalName());
        yield owner.substring(owner.lastIndexOf('/') + 1) + "." + field(f.owner().asInternalName(), f.name().stringValue());
      }
      case InvokeInstruction i -> {
        String owner = i.owner().asInternalName();
        yield i.name().equalsString("valueOf") && owner.startsWith("java/lang/") ? "(" + owner.substring(10) + ")" : named(owner) + "." + i.name().stringValue() + "()";
      }
      case NewObjectInstruction n -> "new " + named(n.className().asInternalName());
      default -> ((Instruction) e).opcode().name().toLowerCase(java.util.Locale.ROOT);
    };
  }

  private static Map<String, String> readDefaults(ClassModel c, String self, String define) {
    Map<String, String> out = new TreeMap<>();
    for (MethodModel m : c.methods()) {
      for (Defined d : defined(m, self)) if (d.target.equals(define)) out.putIfAbsent(d.field, d.value);
    }
    return out;
  }

  /**
   * 1.8 has no accessors: an entity adds its values with a number, `watcher.a(16, (byte) 0)`, in
   * its constructor or in the one method every entity overrides for it. `{index, type, default}`.
   */
  private static List<String> readWatched(ClassModel c) {
    TreeMap<Integer, String> out = new TreeMap<>();
    for (MethodModel m : c.methods()) {
      CodeModel code = m.code().orElse(null);
      boolean constructor = m.methodName().equalsString("<init>");
      if (code == null || !constructor && !m.methodType().equalsString("()V")) continue;
      List<Instruction> since = null;
      for (CodeElement e : code) {
        if (!(e instanceof Instruction in)) continue;
        if (e instanceof FieldInstruction f && f.opcode() == Opcode.GETFIELD && f.type().equalsString("L" + watcher + ";")
            || e instanceof InvokeInstruction g && g.type().equalsString("()L" + watcher + ";")) {
          since = new ArrayList<>();
          continue;
        }
        if (since == null) continue;
        since.add(in);
        if (!(e instanceof InvokeInstruction i) || !i.owner().asInternalName().equals(watcher)) continue;
        boolean typed = i.type().equalsString("(II)V");
        if (i.name().equalsString("a") && (typed || i.type().equalsString("(ILjava/lang/Object;)V"))
            && since.get(0) instanceof ConstantInstruction k && k.constantValue() instanceof Integer index) {
          List<String> value = new ArrayList<>();
          for (Instruction v : since.subList(1, since.size() - 1)) value.add(told(v));
          out.putIfAbsent(index, "[" + index + "," + q(typed ? "type " + String.join(" ", value) : String.join(" ", value)) + "]");
        }
        since = null;
      }
    }
    return new ArrayList<>(out.values());
  }

  private static String watcher = "";

  /** `ldc Self.class; getstatic Serializers.X; invokestatic define(Class, S) A; putstatic Self.Y`. */
  private static List<String> readSynched(ClassModel c, String self) {
    List<String> out = new ArrayList<>();
    CodeModel code = initializer(c);
    if (code == null) return out;
    boolean own = false;
    FieldInstruction serializer = null;
    boolean defined = false;
    // An array of accessors, as 1.9 to 1.12 has for the two paddles of a boat.
    List<FieldInstruction> array = new ArrayList<>();
    for (CodeElement e : code) {
      switch (e) {
        case java.lang.classfile.instruction.ArrayStoreInstruction a -> {
          if (defined) array.add(serializer);
          own = false;
          defined = false;
          serializer = null;
        }
        case ConstantInstruction k -> {
          own = k.constantValue() instanceof ClassDesc d && internal(d).equals(self);
          serializer = null;
          defined = false;
        }
        case FieldInstruction f when f.opcode() == Opcode.GETSTATIC -> { if (own) serializer = f; }
        case InvokeInstruction i when i.opcode() == Opcode.INVOKESTATIC -> {
          String d = i.type().stringValue();
          defined = own && serializer != null && d.startsWith("(Ljava/lang/Class;L") && d.contains(";)L")
              && d.chars().filter(ch -> ch == ';').count() == 3;
        }
        case FieldInstruction f when f.opcode() == Opcode.PUTSTATIC -> {
          if (defined && f.owner().asInternalName().equals(self)) {
            out.add("{\"field\":" + q(field(self, f.name().stringValue())) + ",\"serializer\":"
                + q(field(serializer.owner().asInternalName(), serializer.name().stringValue())) + ",\"holder\":"
                + q(named(serializer.owner().asInternalName())) + ",\"id\":" + q(serializer.owner().asInternalName()) + "}");
          }
          for (int n = 0; n < array.size(); n++) {
            String owner = array.get(n).owner().asInternalName();
            out.add("{\"field\":" + q(field(self, f.name().stringValue()) + "[" + n + "]") + ",\"serializer\":"
                + q(field(owner, array.get(n).name().stringValue())) + ",\"holder\":" + q(named(owner)) + ",\"id\":" + q(owner) + "}");
          }
          array.clear();
          own = false;
          defined = false;
          serializer = null;
        }
        default -> { }
      }
    }
    return out;
  }

  /** Calls that read an enum by its class: `(Class)Enum` and `(Class)EnumSet`. */
  private static void readEnumReads(ClassModel c, String self, List<String> reads) {
    for (MethodModel m : c.methods()) {
      CodeModel code = m.code().orElse(null);
      if (code == null) continue;
      String last = null;
      for (CodeElement e : code) {
        if (!(e instanceof Instruction)) continue;
        if (e instanceof ConstantInstruction k && k.constantValue() instanceof ClassDesc d) {
          last = named(internal(d));
        } else if (e instanceof InvokeInstruction i && last != null) {
          String d = i.type().stringValue();
          if (d.startsWith("(Ljava/lang/Class;)Ljava/lang/Enum") && !i.owner().asInternalName().startsWith("java/")) {
            reads.add("{\"class\":" + q(named(self)) + ",\"id\":" + q(self) + ",\"enum\":" + q(last) + "}");
          }
          last = null;
        }
      }
    }
  }
}
