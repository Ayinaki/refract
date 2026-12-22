import java.io.InputStream;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.MethodModel;
import java.lang.classfile.constantpool.StringEntry;
import java.lang.classfile.instruction.InvokeInstruction;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.zip.ZipFile;

/**
 * Prints every registry of a server from before the data generator's registry report (1.8 to
 * 1.13.2) as JSON: `{"<class>.<field>": {"<id>": "<name>"}}`, and under `entities` the class of every
 * entity the game can make by name.
 *
 *     java OldRegistries.java <server.jar> <out.json>
 *
 * It finds the game's bootstrap through the message its blocks class throws when used too early,
 * runs it, and reads every static registry by its shape, so it needs no names from the jar.
 */
public final class OldRegistries {
  private static Method method(Class<?> c, Class<?> result, Class<?> argument) {
    for (Class<?> k = c; k != null; k = k.getSuperclass()) {
      for (Method m : k.getDeclaredMethods()) {
        if (!Modifier.isStatic(m.getModifiers()) && m.getReturnType() == result && m.getParameterCount() == 1
            && m.getParameterTypes()[0] == argument) {
          m.setAccessible(true);
          return m;
        }
      }
    }
    return null;
  }

  private static String key(Object registry, Object value) throws Exception {
    for (Class<?> k = registry.getClass(); k != null; k = k.getSuperclass()) {
      for (Method m : k.getDeclaredMethods()) {
        if (Modifier.isStatic(m.getModifiers()) || m.getParameterCount() != 1 || m.getParameterTypes()[0] != Object.class
            || m.getReturnType().isPrimitive()) continue;
        m.setAccessible(true);
        Object name;
        try {
          name = m.invoke(registry, value);
        } catch (ReflectiveOperationException e) {
          continue;
        }
        if (name != null && name != value && name.toString().matches("[a-z0-9_.-]+:[A-Za-z0-9_./-]+")) return name.toString();
      }
    }
    return null;
  }

  public static void main(String[] args) throws Exception {
    List<String> names = new ArrayList<>();
    String bootstrap = null;
    try (ZipFile zip = new ZipFile(args[0])) {
      for (var e : java.util.Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class") || n.contains("/") && !n.startsWith("net/minecraft/")) continue;
        names.add(n.substring(0, n.length() - 6).replace('/', '.'));
        ClassModel m;
        try (InputStream in = zip.getInputStream(e)) {
          m = ClassFile.of().parse(in.readAllBytes());
        }
        boolean blocks = false;
        for (var entry : m.constantPool()) {
          if (entry instanceof StringEntry s && s.stringValue().startsWith("Accessed Blocks before Bootstrap")) blocks = true;
        }
        if (!blocks) continue;
        for (MethodModel method : m.methods()) {
          if (!method.methodName().equalsString("<clinit>")) continue;
          for (var code : method.code().orElseThrow()) {
            if (code instanceof InvokeInstruction i && i.type().equalsString("()Z") && bootstrap == null) {
              bootstrap = i.owner().asInternalName().replace('/', '.');
            }
          }
        }
      }
    }
    URLClassLoader loader = new URLClassLoader(new URL[] {Path.of(args[0]).toUri().toURL()}, ClassLoader.getPlatformClassLoader());
    Class<?> boot = loader.loadClass(bootstrap);
    for (Method m : boot.getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && Modifier.isPublic(m.getModifiers()) && m.getParameterCount() == 0
          && m.getReturnType() == void.class) {
        m.invoke(null);
        break;
      }
    }
    Map<String, Map<Integer, String>> out = new TreeMap<>();
    Map<String, String> entities = new TreeMap<>();
    IdentityHashMap<Object, Boolean> seen = new IdentityHashMap<>();
    for (String n : names) {
      Field[] fields;
      try {
        fields = Class.forName(n, false, loader).getDeclaredFields();
      } catch (Throwable e) {
        continue;
      }
      for (Field f : fields) {
        if (!Modifier.isStatic(f.getModifiers()) || f.getType().isPrimitive() || f.getType().getClassLoader() != loader && f.getType() != Map.class) continue;
        Object value;
        try {
          f.setAccessible(true);
          value = f.get(null);
        } catch (Throwable e) {
          continue;
        }
        // Until 1.10 the entities are a plain map from name to class, among others of the kind.
        if (value instanceof java.util.HashMap<?, ?> byName && byName.size() > entities.size() && byName.containsKey("Creeper")
            && byName.get("Creeper") instanceof Class<?>) {
          entities.clear();
          for (var e : byName.entrySet()) entities.put(e.getKey().toString(), ((Class<?>) e.getValue()).getName());
        }
        if (!(value instanceof Iterable<?> all) || seen.put(value, true) != null) continue;
        Method id = method(value.getClass(), int.class, Object.class);
        if (id == null) continue;
        Map<Integer, String> entries = new TreeMap<>();
        for (Object o : all) {
          if (o == null) continue;
          String name = key(value, o);
          if (name != null) entries.put((Integer) id.invoke(value, o), name);
          if (name != null && o instanceof Class<?> c) entities.put(name.replace("minecraft:", ""), c.getName());
        }
        if (!entries.isEmpty()) out.put(n + "." + f.getName(), entries);
      }
    }
    StringBuilder s = new StringBuilder("{\n\"entities\":{");
    for (var e : entities.entrySet()) {
      s.append(s.charAt(s.length() - 1) == '{' ? "" : ",").append('"').append(e.getKey()).append("\":\"").append(e.getValue().replace('.', '/')).append('"');
    }
    s.append('}');
    for (var r : out.entrySet()) {
      s.append(",\n").append('"').append(r.getKey()).append("\":{");
      boolean first = true;
      for (var e : r.getValue().entrySet()) {
        s.append(first ? "" : ",").append('"').append(e.getKey()).append("\":\"").append(e.getValue()).append('"');
        first = false;
      }
      s.append('}');
    }
    Files.writeString(Path.of(args[1]), s.append("}\n"));
    System.exit(0);
  }
}
