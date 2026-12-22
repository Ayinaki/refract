import java.io.InputStream;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.constantpool.StringEntry;
import java.lang.classfile.instruction.ConstantInstruction;
import java.lang.classfile.instruction.InvokeInstruction;
import java.lang.classfile.instruction.NewObjectInstruction;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.StringJoiner;
import java.util.TreeMap;
import java.util.zip.ZipFile;

/**
 * The numbers and names 1.8 to 1.13.2 give their blocks, items, entities, particles, sounds, effects, enchantments
 * and biomes, read from the running game: those versions have no report of them.
 *
 *     java OldRegistries.java <server.jar> <out.json>
 *
 * The jars have no names. A registry is known by its type, which is that of the blocks' own, and by a name in it.
 * Where a version has no registry of something it has a table and names beside it, which are found the same way.
 */
public final class OldRegistries {
  static URLClassLoader loader;
  static final Map<String, Map<Integer, String>> LISTS = new TreeMap<>();
  /** A name only one list has, for each list. */
  static final Map<String, String> KNOWN = Map.of("ambient.cave", "sound", "speed", "effect", "protection", "enchantment",
      "plains", "biome", "Plains", "biome", "creeper", "entity_type", "Creeper", "entity_type", "dripping_water", "particle");

  static String plain(Object name) {
    return name.toString().replaceFirst("^minecraft:", "");
  }

  static boolean isName(Object o) {
    return o != null && !(o instanceof String) && o.toString().matches("[a-z0-9_.-]+:[A-Za-z0-9_./-]+");
  }

  static Object call(Method m, Object on, Object... given) {
    try {
      m.setAccessible(true);
      return m.invoke(on, given);
    } catch (ReflectiveOperationException | IllegalArgumentException e) {
      return null;
    }
  }

  static List<Method> methods(Class<?> c) {
    List<Method> out = new ArrayList<>();
    for (Class<?> k = c; k != null && k != Object.class; k = k.getSuperclass()) out.addAll(List.of(k.getDeclaredMethods()));
    return out;
  }

  static void keep(Map<Integer, String> list) {
    for (var known : KNOWN.entrySet()) {
      // Potions have names of effects too, but are fewer.
      if (list.containsValue(known.getKey()) && list.size() > LISTS.getOrDefault(known.getValue(), Map.of()).size()) LISTS.put(known.getValue(), list);
    }
  }

  /** The names a registry gives, by number. */
  static Map<Integer, String> read(Iterable<?> registry) {
    Map<Integer, String> list = new TreeMap<>();
    for (Object value : registry) {
      Integer id = null;
      String name = null;
      for (Method m : methods(registry.getClass())) {
        if (m.getParameterCount() != 1 || Modifier.isStatic(m.getModifiers()) || !m.getParameterTypes()[0].isInstance(value)) continue;
        if (m.getReturnType() == int.class && id == null && !m.getName().equals("compareTo")) id = (Integer) call(m, registry, value);
        else if (!m.getReturnType().isPrimitive() && name == null && call(m, registry, value) instanceof Object o && isName(o)) name = plain(o);
      }
      if (id != null && name != null) list.put(id, name);
    }
    return list;
  }

  /** 1.8's effects, enchantments and biomes: a table of the class's own kind, and a map of names. */
  static void table(Class<?> c) throws Exception {
    List<Object[]> tables = new ArrayList<>();
    List<Map<?, ?>> named = new ArrayList<>();
    for (Field f : c.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers())) continue;
      f.setAccessible(true);
      if (f.getType().isArray() && f.getType().getComponentType() == c) tables.add((Object[]) f.get(null));
      else if (Map.class.isAssignableFrom(f.getType())) named.add((Map<?, ?>) f.get(null));
    }
    for (Object[] table : tables) for (Map<?, ?> names : named) {
      Map<Integer, String> list = new TreeMap<>();
      for (var e : names.entrySet()) for (int id = 0; id < table.length; id++) if (table[id] == e.getValue() && table[id] != null) list.put(id, plain(e.getKey()));
      keep(list);
    }
  }

  /** The mobs of 1.8 to 1.10: a map from numbers to classes, and one from classes to names. */
  static void mobs(Class<?> c) throws Exception {
    Map<Integer, Class<?>> numbers = new TreeMap<>();
    Map<Class<?>, String> names = new java.util.HashMap<>();
    for (Field f : c.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || !Map.class.isAssignableFrom(f.getType())) continue;
      f.setAccessible(true);
      for (var e : ((Map<?, ?>) f.get(null)).entrySet()) {
        if (e.getKey() instanceof Integer id && e.getValue() instanceof Class<?> k) numbers.put(id, k);
        if (e.getKey() instanceof Class<?> k && e.getValue() instanceof String name) names.put(k, name);
        if (e.getKey() instanceof Class<?> k && e.getValue() instanceof Integer id) numbers.put(id, k);
      }
    }
    Map<Integer, String> list = new TreeMap<>();
    numbers.forEach((id, k) -> { if (names.containsKey(k)) list.put(id, names.get(k)); });
    keep(list);
  }

  static void particles(Class<?> c) throws Exception {
    Map<Integer, String> list = new TreeMap<>();
    for (Object one : c.getEnumConstants()) {
      Integer id = null;
      String name = null;
      for (Field f : c.getDeclaredFields()) {
        if (Modifier.isStatic(f.getModifiers())) continue;
        f.setAccessible(true);
        if (f.getType() == int.class && id == null) id = f.getInt(one);
        if (f.getType() == String.class && name == null) name = (String) f.get(one);
      }
      list.put(id, name);
    }
    LISTS.put("particle", list);
  }

  /**
   * The numbers of Spawn Object, which are in no registry: the one method that makes the same packet for one kind of
   * entity after the other, each with its number.
   */
  static void objects(Map<String, ClassModel> classes) {
    for (ClassModel c : classes.values()) for (var m : c.methods()) {
      if (m.code().isEmpty()) continue;
      Map<String, Map<Integer, String>> made = new TreeMap<>();
      String packet = null;
      Integer number = null;
      for (var code : m.code().get()) {
        if (code instanceof NewObjectInstruction n) {
          packet = n.className().asInternalName();
          number = null;
        } else if (code instanceof ConstantInstruction k && k.constantValue() instanceof Integer i && packet != null && number == null && i > 0) number = i;
        else if (code instanceof InvokeInstruction i && packet != null && number != null && i.owner().asInternalName().equals(packet) && i.name().equalsString("<init>")
            && i.type().stringValue().matches("[(]L(?!java)[^;]*;I.*") && !m.methodName().equalsString("<clinit>")) made.computeIfAbsent(packet, p -> new TreeMap<>()).put(number, "object");
      }
      for (var list : made.values()) if (list.size() > LISTS.getOrDefault("object_type", Map.of()).size() && list.size() > 15) LISTS.put("object_type", list);
    }
  }

  public static void main(String[] args) throws Exception {
    Map<String, ClassModel> classes = new TreeMap<>();
    try (ZipFile zip = new ZipFile(args[0])) {
      for (var e : Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class") || n.contains("/") && !n.startsWith("net/minecraft/")) continue;
        try (InputStream in = zip.getInputStream(e)) {
          classes.put(n.substring(0, n.length() - 6), ClassFile.of().parse(in.readAllBytes()));
        }
      }
    }
    // `Blocks` asks the class that starts the game whether it has.
    String holder = null, items = null, start = null, particles = null;
    for (var c : classes.entrySet()) for (var entry : c.getValue().constantPool()) {
      if (!(entry instanceof StringEntry s)) continue;
      if (s.stringValue().startsWith("Accessed Blocks before Bootstrap")) holder = c.getKey();
      if (s.stringValue().startsWith("Accessed Items before Bootstrap")) items = c.getKey();
      if (s.stringValue().equals("EXPLOSION_NORMAL")) particles = c.getKey();
    }
    for (var m : classes.get(holder).methods()) {
      if (!m.methodName().equalsString("<clinit>")) continue;
      for (var code : m.code().orElseThrow()) if (start == null && code instanceof InvokeInstruction i && i.type().equalsString("()Z")) start = i.owner().asInternalName();
    }
    loader = new URLClassLoader(new URL[] {Path.of(args[0]).toUri().toURL()}, ClassLoader.getPlatformClassLoader());
    for (Method m : load(start).getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && Modifier.isPublic(m.getModifiers()) && m.getParameterCount() == 0 && m.getReturnType() == void.class) {
        m.invoke(null);
        break;
      }
    }

    Class<?> block = most(load(holder)), item = most(load(items));

    // The classes a registry can be declared as: those of the registries in the block's own class, or, in 1.13,
    // where the block's class has none, everything the holder of all registries has.
    Map<Integer, String> states = new TreeMap<>();
    Set<String> types = new LinkedHashSet<>();
    for (Field f : block.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || !Iterable.class.isAssignableFrom(f.getType()) || Collection.class.isAssignableFrom(f.getType())) continue;
      f.setAccessible(true);
      Iterable<?> all = (Iterable<?>) f.get(null);
      Object first = all.iterator().next();
      if (block.isInstance(first)) {
        for (Class<?> k = f.getType(); k != null && k != Object.class; k = k.getSuperclass()) types.add(k.getName().replace('.', '/'));
        continue;
      }
      Method numbered = null, owner = null;
      for (Method m : methods(all.getClass())) if (m.getParameterCount() == 1 && m.getParameterTypes()[0] == int.class && !m.getReturnType().isPrimitive()) numbered = m;
      for (Method m : first.getClass().getMethods()) if (m.getReturnType() == block && m.getParameterCount() == 0) owner = m;
      if (numbered == null || owner == null) continue;
      for (int id = 0; id < 1 << 16; id++) {
        Object state = call(numbered, all, id);
        if (state != null) states.put(id, plain(call(owner, state).toString().replaceFirst("^Block[{]", "").replaceFirst("[}]$", "")));
      }
    }
    if (types.isEmpty()) for (var c : classes.entrySet()) {
      // 1.13: the interface that has a registry of blocks, and what it is itself.
      long own = c.getValue().fields().stream().filter(f -> f.fieldType().equalsString("L" + c.getKey() + ";")).count();
      if (own > 10 && Iterable.class.isAssignableFrom(load(c.getKey()))) types.add(c.getKey());
    }
    for (var c : classes.entrySet()) {
      boolean registry = false, table = false, maps = false;
      for (var f : c.getValue().fields()) {
        if ((f.flags().flagsMask() & Modifier.STATIC) == 0) continue;
        String type = f.fieldType().stringValue();
        registry |= type.startsWith("L") && types.contains(type.substring(1, type.length() - 1));
        table |= type.equals("[L" + c.getKey() + ";");
        maps |= type.equals("Ljava/util/Map;");
      }
      if (registry) for (Field f : load(c.getKey()).getDeclaredFields()) {
        if (!Modifier.isStatic(f.getModifiers()) || !types.contains(f.getType().getName().replace('.', '/'))) continue;
        f.setAccessible(true);
        Iterable<?> all = (Iterable<?>) f.get(null);
        if (all == null) continue;
        var it = all.iterator();
        Object first = it.hasNext() ? it.next() : null;
        if (block.isInstance(first)) LISTS.put("block", read(all));
        else if (item.isInstance(first)) LISTS.put("item", read(all));
        else keep(read(all));
      }
      if (maps) {
        boolean creeper = false;
        for (var entry : c.getValue().constantPool()) creeper |= entry instanceof StringEntry s && s.stringValue().equals("Creeper");
        if (creeper && !LISTS.containsKey("entity_type")) mobs(load(c.getKey()));
        if (table) table(load(c.getKey()));
      }
    }
    if (particles != null && load(particles).isEnum()) particles(load(particles));
    if (!states.isEmpty()) LISTS.put("block_state", states);
    objects(classes);

    StringJoiner out = new StringJoiner(",\n", "{\n", "\n}\n");
    LISTS.forEach((kind, list) -> {
      StringJoiner one = new StringJoiner(",", "{", "}");
      list.forEach((id, name) -> one.add("\"" + id + "\":\"" + name + "\""));
      out.add("\"" + kind + "\":" + one);
    });
    Files.writeString(Path.of(args[1]), out.toString());
    StringJoiner said = new StringJoiner(", ");
    LISTS.forEach((kind, list) -> said.add(list.size() + " " + kind));
    System.out.println(said);
    System.exit(0);
  }

  /** The type most of the fields of `holder` have. */
  static Class<?> most(Class<?> holder) {
    Map<Class<?>, Integer> seen = new java.util.HashMap<>();
    for (Field f : holder.getDeclaredFields()) seen.merge(f.getType(), 1, Integer::sum);
    return seen.entrySet().stream().max(Map.Entry.comparingByValue()).orElseThrow().getKey();
  }

  static Class<?> load(String name) throws Exception {
    return Class.forName(name.replace('/', '.'), true, loader);
  }
}
