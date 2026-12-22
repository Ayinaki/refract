import java.io.InputStream;
import java.lang.classfile.ClassFile;
import java.lang.classfile.ClassModel;
import java.lang.classfile.Instruction;
import java.lang.classfile.MethodModel;
import java.lang.classfile.instruction.ConstantInstruction;
import java.lang.classfile.instruction.InvokeInstruction;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.zip.ZipFile;

/**
 * The hit box of every entity class of a version before 1.14 (1.8 to 1.13.2), where a constructor sets
 * it with two floats: `{"<class>": [width, height]}`, for the classes that set one themselves or
 * have a parent that does.
 *
 *     java OldSizes.java <server.jar> <out.json>
 *
 * It parses class files and runs nothing.
 */
public final class OldSizes {
  private static final Map<String, ClassModel> CLASSES = new HashMap<>();

  // The last pair of constants a constructor gives to a method (FF)V of its own.
  private static float[] own(ClassModel c) {
    float[] found = null;
    for (MethodModel m : c.methods()) {
      if (!m.methodName().equalsString("<init>") || m.code().isEmpty()) continue;
      List<Float> floats = new ArrayList<>();
      for (var e : m.code().get()) {
        if (!(e instanceof Instruction)) continue;
        if (e instanceof ConstantInstruction k && k.constantValue() instanceof Float f) {
          floats.add(f);
        } else {
          if (e instanceof InvokeInstruction i && i.type().equalsString("(FF)V") && floats.size() >= 2) {
            found = new float[] {floats.get(floats.size() - 2), floats.get(floats.size() - 1)};
          }
          floats.clear();
        }
      }
    }
    return found;
  }

  public static void main(String[] args) throws Exception {
    try (ZipFile zip = new ZipFile(args[0])) {
      for (var e : java.util.Collections.list(zip.entries())) {
        String n = e.getName();
        if (!n.endsWith(".class") || n.contains("/") && !n.startsWith("net/minecraft/")) continue;
        try (InputStream in = zip.getInputStream(e)) {
          ClassModel m = ClassFile.of().parse(in.readAllBytes());
          CLASSES.put(m.thisClass().asInternalName(), m);
        }
      }
    }
    Map<String, String> out = new TreeMap<>();
    for (String name : CLASSES.keySet()) {
      for (ClassModel c = CLASSES.get(name); c != null; c = c.superclass().map(s -> CLASSES.get(s.asInternalName())).orElse(null)) {
        float[] size = own(c);
        if (size == null) continue;
        out.put(name, "[" + size[0] + "," + size[1] + "]");
        break;
      }
    }
    StringBuilder s = new StringBuilder();
    for (var e : out.entrySet()) s.append(s.isEmpty() ? "{\n" : ",\n").append('"').append(e.getKey()).append("\":").append(e.getValue());
    Files.writeString(Path.of(args[1]), s.append("}\n"));
  }
}
