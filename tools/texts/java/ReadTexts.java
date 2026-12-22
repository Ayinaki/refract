import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.DataInput;
import java.io.DataInputStream;
import java.io.InputStreamReader;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;

/**
 * Asks a Minecraft version's own code whether it can read a text, as a client does with every text a server sends:
 *
 *     java -cp <jar and its libraries> ReadTexts.java <mappings.txt or ->  < texts  > answers
 *
 * One text a line: its bytes on the network, in hexadecimal. One line for each comes back: `ok`, or what the game says is wrong. From 1.20.3 on a text is
 * NBT that goes through `ComponentSerialization.CODEC`, and a client that gets an error there closes the connection.
 * Names are Mojang's, through the published mappings before 26.1. No game is started and nothing is drawn.
 */
public final class ReadTexts {
  /** A method as the jar has it: its name, and what it takes and gives back, which a name alone doesn't tell there. */
  private record Own(String name, String gives, List<String> takes) {}

  private static final Map<String, String> CLASSES = new HashMap<>();
  private static final Map<String, String> FIELDS = new HashMap<>();
  private static final Map<String, List<Own>> METHODS = new HashMap<>();

  private static void readMappings(Path file) throws Exception {
    List<String> lines = Files.readAllLines(file);
    for (String line : lines) {
      int arrow = line.indexOf(" -> ");
      if (arrow > 0 && !line.startsWith(" ") && !line.startsWith("#")) CLASSES.put(line.substring(0, arrow), line.substring(arrow + 4, line.length() - 1));
    }
    String owner = null;
    for (String line : lines) {
      int arrow = line.indexOf(" -> ");
      if (arrow < 0 || line.startsWith("#")) continue;
      if (!line.startsWith(" ")) { owner = line.substring(0, arrow); continue; }
      String left = line.substring(0, arrow).trim();
      String own = line.substring(arrow + 4);
      int open = left.indexOf('(');
      if (open < 0) { FIELDS.put(owner + "." + left.substring(left.lastIndexOf(' ') + 1), own); continue; }
      String head = left.substring(0, open);
      String name = head.substring(head.lastIndexOf(' ') + 1);
      String gives = head.substring(0, head.lastIndexOf(' ')).replaceAll("^[0-9:]+", "");
      List<String> takes = new ArrayList<>();
      for (String t : left.substring(open + 1, left.lastIndexOf(')')).split(",")) if (!t.isEmpty()) takes.add(jar(t));
      METHODS.computeIfAbsent(owner + "." + name, k -> new ArrayList<>()).add(new Own(own, jar(gives), takes));
    }
  }

  private static String jar(String type) {
    String plain = type.replace("[]", "");
    return CLASSES.getOrDefault(plain, plain) + type.substring(plain.length());
  }

  private static Class<?> cls(String name) throws Exception {
    return Class.forName(CLASSES.getOrDefault(name, name));
  }

  private static Object field(String owner, String name) throws Exception {
    Field f = cls(owner).getDeclaredField(FIELDS.getOrDefault(owner + "." + name, name));
    f.setAccessible(true);
    return f.get(null);
  }

  /** The method of that name which takes these. Null if there is none. */
  private static Method method(String owner, String name, Object... args) throws Exception {
    List<Own> known = METHODS.get(owner + "." + name);
    for (Method m : cls(owner).getDeclaredMethods()) {
      Class<?>[] want = m.getParameterTypes();
      if (want.length != args.length) continue;
      List<String> takes = Arrays.stream(want).map(Class::getTypeName).toList();
      if (known == null ? !m.getName().equals(name) : !known.contains(new Own(m.getName(), m.getReturnType().getTypeName(), takes))) continue;
      boolean fits = true;
      for (int i = 0; i < want.length; i++) fits &= want[i].isInstance(args[i]);
      if (!fits) continue;
      m.setAccessible(true);
      return m;
    }
    return null;
  }

  private static Object call(String owner, Object on, String name, Object... args) throws Exception {
    Method m = method(owner, name, args);
    if (m == null) throw new NoSuchMethodException(owner + "." + name);
    return m.invoke(on, args);
  }

  public static void main(String[] args) throws Exception {
    // The game takes the streams for its log.
    var out = System.out;
    var err = System.err;
    try {
      read(args[0], out);
    } catch (Throwable e) {
      e.printStackTrace(err);
      System.exit(1);
    }
    out.flush();
    System.exit(0);
  }

  private static void read(String mappings, java.io.PrintStream out) throws Exception {
    if (!mappings.equals("-")) readMappings(Path.of(mappings));
    call("net.minecraft.SharedConstants", null, "tryDetectVersion");
    call("net.minecraft.server.Bootstrap", null, "bootStrap");
    Object ops = field("net.minecraft.nbt.NbtOps", "INSTANCE");
    // The registries a data pack fills, as Mojang's own has them. Before 1.20.5 no text names anything in one.
    String made = "net.minecraft.data.registries.VanillaRegistries";
    Object vanilla = call(made, null, method(made, "createLookup") != null ? "createLookup" : "createWorldLookup");
    String provider = "net.minecraft.core.HolderLookup$Provider";
    if (method(provider, "createSerializationContext", ops) != null) ops = call(provider, vanilla, "createSerializationContext", ops);
    Object codec = field("net.minecraft.network.chat.ComponentSerialization", "CODEC");
    Class<?> dynamicOps = Class.forName("com.mojang.serialization.DynamicOps");
    Method parse = Class.forName("com.mojang.serialization.Decoder").getMethod("parse", dynamicOps, Object.class);
    Method error = Class.forName("com.mojang.serialization.DataResult").getMethod("error");
    String accounter = "net.minecraft.nbt.NbtAccounter";
    var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
    for (String line; (line = in.readLine()) != null;) {
      if (line.isBlank()) continue;
      String answer;
      try {
        DataInput bytes = new DataInputStream(new ByteArrayInputStream(HexFormat.of().parseHex(line.trim())));
        Object tag = call("net.minecraft.nbt.NbtIo", null, "readAnyTag", bytes, call(accounter, null, "unlimitedHeap"));
        Object result = ((java.util.Optional<?>) error.invoke(parse.invoke(codec, ops, tag))).orElse(null);
        answer = result == null ? "ok" : String.valueOf(result.getClass().getMethod("message").invoke(result)).replace('\n', ' ');
      } catch (Throwable e) {
        Throwable cause = e;
        while (cause.getCause() != null) cause = cause.getCause();
        answer = "fails: " + cause;
      }
      out.println(answer);
    }
  }
}
