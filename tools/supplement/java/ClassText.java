import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.spi.ToolProvider;
import java.util.zip.ZipFile;

/**
 * Writes javap's disassembly of every class under a package prefix of a jar, one text file per
 * class, with constant pool indexes removed so that the same code gives the same text in two
 * versions. tools/supplement/classdiff.mjs compares two such folders. The output stays in the
 * supplement cache and is never committed.
 *
 *     java ClassText.java <jar> <out-dir> [package-prefix]
 *
 * The prefix `<root>` takes only the classes at the top of the jar, which is where an obfuscated
 * jar before 1.14.4's has the game (check/jars114.mjs).
 */
public final class ClassText {
    public static void main(String[] args) throws IOException {
        Path jar = Path.of(args[0]);
        Path out = Path.of(args[1]);
        String prefix = args.length > 2 ? args[2] : "net/minecraft/";
        ToolProvider javap = ToolProvider.findFirst("javap").orElseThrow();
        List<String> names = new ArrayList<>();
        try (ZipFile zip = new ZipFile(jar.toFile())) {
            zip.stream().forEach(e -> {
                String n = e.getName();
                if (n.endsWith(".class") && (prefix.equals("<root>") ? !n.contains("/") : n.startsWith(prefix))) {
                    names.add(n.substring(0, n.length() - 6));
                }
            });
        }
        Collections.sort(names);
        for (String name : names) {
            StringWriter text = new StringWriter();
            StringWriter err = new StringWriter();
            int rc = javap.run(new PrintWriter(text), new PrintWriter(err), "-c", "-p", "-constants", "-cp", jar.toString(), name.replace('/', '.'));
            if (rc != 0) {
                throw new IllegalStateException("javap failed on " + name + ": " + err);
            }
            String normalized = text.toString()
                .replaceAll("#\\d+(:#\\d+)?(, *\\d+)?", "#")
                .replaceAll("(?m)^Compiled from .*\\R", "");
            Path file = out.resolve(name + ".txt");
            Files.createDirectories(file.getParent());
            Files.writeString(file, normalized, StandardCharsets.UTF_8);
        }
        System.out.println(names.size() + " classes");
    }
}
