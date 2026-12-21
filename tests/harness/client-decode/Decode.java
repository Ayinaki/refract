// Runs Mojang's own packet decoders on a recorded stream, without a window: what a real client would
// refuse, this refuses. ../bin/client-decode.js fetches the client jar and starts this.
//
//   java -cp <client jar and libraries> Decode <protocol> <mappings file or -> <stream>
//
// The stream is xlate's framing: a VarInt length before each packet. From 1.20.2 (764) it starts in the
// configuration, before that in play. Each line of output is `ok`, `bad` or `end` and tab-separated fields.
//
// Three ways in, by age. Before 1.14.4 there are no official names, so the classes are found by their
// shape. From there to 1.20.4 the packets have constructors behind `ConnectionProtocol`. From 1.20.5 they
// have codecs, and the registries of the configuration must be built first, as the client builds them.
import java.io.*;
import java.lang.reflect.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;
import java.util.function.Function;
import java.util.jar.*;
import java.util.stream.Stream;

import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;

public final class Decode {
    static final PrintStream OUT = System.out;
    static Names names;

    public static void main(String[] args) throws Throwable {
        int protocol = Integer.parseInt(args[0]);
        names = new Names(args[1]);
        byte[] stream = Files.readAllBytes(Path.of(args[2]));
        System.setOut(System.err);
        Decoder decoder = protocol < 498 ? new Shaped() : protocol < 766 ? new Built(protocol) : new Coded();
        String state = protocol < 764 ? "play" : "configuration";
        int index = 0;
        for (int at = 0; at < stream.length; index++) {
            int size = 0;
            for (int shift = 0; ; shift += 7) {
                byte b = stream[at++];
                size |= (b & 127) << shift;
                if (b >= 0) break;
            }
            byte[] packet = Arrays.copyOfRange(stream, at, at + size);
            at += size;
            ByteBuf in = Unpooled.wrappedBuffer(packet);
            int id = 0;
            for (int shift = 0; ; shift += 7) {
                byte b = in.readByte();
                id |= (b & 127) << shift;
                if (b >= 0) break;
            }
            String next = state;
            try {
                Object read = decoder.decode(state, id, in, packet);
                if (in.isReadable()) throw new IOException(in.readableBytes() + " bytes left over");
                if (decoder.finishes(read)) next = "play";
                OUT.println("ok\t" + state + "\t" + id);
            } catch (Throwable e) {
                OUT.println("bad\t" + state + "\t" + id + "\t" + index + "\t" + reason(e));
                if (decoder.finishing(state, id)) next = "play";
            }
            state = next;
        }
        OUT.println("end\t" + state + "\t" + index);
        OUT.flush();
        System.exit(0);
    }

    // The whole chain of causes on one line. The innermost usually names the field.
    static String reason(Throwable e) {
        StringBuilder out = new StringBuilder();
        for (int depth = 0; e != null && depth < 8; e = e.getCause(), depth++) {
            if (e instanceof InvocationTargetException) continue;
            if (out.length() > 0) out.append(" <- ");
            out.append(names.mojang(e.getClass().getName())).append(": ").append(e.getMessage());
            if (e.getCause() == null) for (int i = 0; i < Math.min(4, e.getStackTrace().length); i++) {
                StackTraceElement f = e.getStackTrace()[i];
                out.append(" @").append(names.mojang(f.getClassName())).append('.').append(f.getMethodName());
            }
        }
        String line = out.toString().replaceAll("[\\t\\r\\n]+", " ");
        return line.length() > 1500 ? line.substring(0, 1500) + "..." : line;
    }

    interface Decoder {
        Object decode(String state, int id, ByteBuf in, byte[] packet) throws Throwable;

        default boolean finishes(Object packet) throws Throwable { return false; }

        default boolean finishing(String state, int id) { return false; }
    }

    // `Packet read(buf)` made by an enum's `Packet get(direction, id)`, whatever they are called.
    static class Shaped implements Decoder {
        Object play;
        Object clientbound;
        Method create;
        Method read;
        Constructor<?> buffer;

        Shaped() throws Throwable {
            List<String> all = new ArrayList<>();
            Method start = null;
            Path jar = clientJar();
            try (JarFile file = new JarFile(jar.toFile())) {
                for (JarEntry entry : Collections.list(file.entries())) {
                    String name = entry.getName();
                    if (!name.endsWith(".class") || name.contains("/") && !name.startsWith("net/minecraft/")) continue;
                    byte[] code = file.getInputStream(entry).readAllBytes();
                    String text = new String(code, StandardCharsets.ISO_8859_1);
                    String type = name.substring(0, name.length() - 6).replace('/', '.');
                    if (text.contains("java/lang/Enum") && text.contains("java/lang/IllegalAccessException") || text.contains("java/lang/Enum") && text.contains("BiMap")) all.add(type);
                    // Mojang's `Bootstrap` is the class that sends the standard streams to the log.
                    if (text.contains("STDOUT") && text.contains("STDERR") && !type.contains(".")) {
                        for (Method m : load(type).getDeclaredMethods()) {
                            if (Modifier.isStatic(m.getModifiers()) && Modifier.isPublic(m.getModifiers())
                                && m.getParameterCount() == 0 && m.getReturnType() == void.class && start == null) start = m;
                        }
                    }
                }
            }
            if (start == null) throw new IllegalStateException("no Bootstrap in " + jar);
            start.invoke(null);
            for (String type : all) {
                Class<?> c = load(type);
                if (!c.isEnum()) continue;
                for (Method m : c.getDeclaredMethods()) {
                    Class<?>[] p = m.getParameterTypes();
                    if (p.length != 2 || !p[0].isEnum() || p[1] != int.class || !m.getReturnType().isInterface()) continue;
                    create = m;
                    play = c.getEnumConstants()[1];
                    clientbound = p[0].getEnumConstants()[1];
                }
            }
            if (create == null) throw new IllegalStateException("no packet table in " + jar);
            // `read` comes before `write` in the interface, and the names were given in that order.
            Stream.of(create.getReturnType().getDeclaredMethods())
                .filter(m -> m.getParameterCount() == 1 && ByteBuf.class.isAssignableFrom(m.getParameterTypes()[0]))
                .min(Comparator.comparing(Method::getName)).ifPresent(m -> read = m);
            buffer = read.getParameterTypes()[0].getConstructor(ByteBuf.class);
            create.setAccessible(true);
        }

        public Object decode(String state, int id, ByteBuf in, byte[] packet) throws Throwable {
            Object made = create.invoke(play, clientbound, id);
            if (made == null) throw new IOException("Bad packet id " + id);
            read.invoke(made, buffer.newInstance(in));
            return made;
        }
    }

    // 1.14.4 to 1.20.4.
    static class Built implements Decoder {
        static final String NET = "net.minecraft.network.";
        final int protocol;
        final Object clientbound;
        final Class<?> phase = names.load(NET + "ConnectionProtocol");
        final Class<?> flow = names.load(NET + "protocol.PacketFlow");
        final Constructor<?> buffer = names.load(NET + "FriendlyByteBuf").getConstructor(ByteBuf.class);

        Built(int protocol) throws Throwable {
            this.protocol = protocol;
            bootstrap();
            clientbound = names.field(NET + "protocol.PacketFlow", "CLIENTBOUND").get(null);
        }

        public Object decode(String state, int id, ByteBuf in, byte[] packet) throws Throwable {
            Object buf = buffer.newInstance(in);
            Object now = names.field(NET + "ConnectionProtocol", state.toUpperCase(Locale.ROOT)).get(null);
            String self = NET + "ConnectionProtocol", bufName = NET + "FriendlyByteBuf", flowName = NET + "protocol.PacketFlow";
            Object made;
            if (protocol >= 764) {
                Object codec = names.method(self, "codec", flowName).invoke(now, clientbound);
                made = names.method(self + "$CodecData", "createPacket", "int", bufName).invoke(codec, id, buf);
            } else if (protocol >= 755) {
                made = names.method(self, "createPacket", flowName, "int", bufName).invoke(now, clientbound, id, buf);
            } else {
                made = names.method(self, "createPacket", flowName, "int").invoke(now, clientbound, id);
                if (made != null) names.method(NET + "protocol.Packet", "read", bufName).invoke(made, buf);
            }
            if (made == null) throw new IOException("Bad packet id " + id);
            return made;
        }

        public boolean finishes(Object packet) {
            return names.mojang(packet.getClass().getName()).endsWith(".ClientboundFinishConfigurationPacket");
        }
    }

    // From 1.20.5.
    static class Coded implements Decoder {
        static final String NET = "net.minecraft.network.";
        final Method decode = names.method(NET + "codec.StreamDecoder", "decode", "java.lang.Object");
        final Method codec = names.method(NET + "ProtocolInfo", "codec");
        final Object configuration;
        final Object collector;
        Object play;

        Coded() throws Throwable {
            bootstrap();
            configuration = codec.invoke(names.field(NET + "protocol.configuration.ConfigurationProtocols", "CLIENTBOUND").get(null));
            Constructor<?> c = names.load("net.minecraft.client.multiplayer.RegistryDataCollector").getDeclaredConstructor();
            c.setAccessible(true);
            collector = c.newInstance();
        }

        public Object decode(String state, int id, ByteBuf in, byte[] packet) throws Throwable {
            Object read = decode.invoke(state.equals("play") ? play : configuration, in);
            if (state.equals("play")) return read;
            String type = names.mojang(read.getClass().getName());
            String data = "net.minecraft.client.multiplayer.RegistryDataCollector";
            if (type.endsWith(".ClientboundRegistryDataPacket")) {
                names.method(data, "appendContents", "net.minecraft.resources.ResourceKey", "java.util.List")
                    .invoke(collector, names.method(type, "registry").invoke(read), names.method(type, "entries").invoke(read));
            } else if (type.endsWith(".ClientboundUpdateTagsPacket")) {
                names.method(data, "appendTags", "java.util.Map").invoke(collector, names.method(type, "getTags").invoke(read));
            } else if (finishes(read)) {
                registries();
            }
            return read;
        }

        // `ClientConfigurationPacketListenerImpl.handleConfigurationFinished`: every registry is read here.
        void registries() throws Throwable {
            String data = "net.minecraft.client.multiplayer.RegistryDataCollector";
            Object layers = names.method("net.minecraft.client.multiplayer.ClientRegistryLayer", "createRegistryAccess").invoke(null);
            Object before = names.method("net.minecraft.core.LayeredRegistryAccess", "compositeAccess").invoke(layers);
            Object none = names.field("net.minecraft.server.packs.resources.ResourceProvider", "EMPTY").get(null);
            Object access = names.any(data, "collectGameRegistries", 3).invoke(collector, none, before, false);
            Object decorate = names.method(NET + "RegistryFriendlyByteBuf", "decorator", "net.minecraft.core.RegistryAccess").invoke(null, access);
            Object template = names.first(NET + "protocol.game.GameProtocols", "CLIENTBOUND_TEMPLATE", "CLIENTBOUND").get(null);
            Method bind = null;
            for (String type : new String[] {NET + "protocol.SimpleUnboundProtocol", NET + "ProtocolInfo$Unbound"}) {
                if (bind == null && names.has(type)) bind = names.method(type, "bind", "java.util.function.Function");
            }
            play = codec.invoke(bind.invoke(template, decorate));
        }

        public boolean finishes(Object packet) {
            return names.mojang(packet.getClass().getName()).endsWith(".ClientboundFinishConfigurationPacket");
        }

        public boolean finishing(String state, int id) { return false; }
    }

    static void bootstrap() throws Throwable {
        if (names.has("net.minecraft.SharedConstants", "tryDetectVersion")) names.method("net.minecraft.SharedConstants", "tryDetectVersion").invoke(null);
        names.method("net.minecraft.server.Bootstrap", "bootStrap").invoke(null);
    }

    static Path clientJar() {
        return Path.of(System.getProperty("java.class.path").split(File.pathSeparator)[0]);
    }

    static Class<?> load(String name) throws ClassNotFoundException {
        return Class.forName(name, false, Decode.class.getClassLoader());
    }

    // Mojang's names, through the official mappings where the jar is obfuscated.
    static final class Names {
        final Map<String, String> toJar = new HashMap<>();
        final Map<String, String> toMojang = new HashMap<>();
        final Map<String, List<String[]>> members = new HashMap<>();
        final boolean plain;
        final Map<String, Method> known = new HashMap<>();

        Names(String file) throws IOException {
            plain = file.equals("-");
            if (plain) return;
            List<String[]> now = null;
            for (String line : Files.readAllLines(Path.of(file))) {
                if (line.startsWith("#") || line.trim().startsWith("#")) continue;
                int arrow = line.indexOf(" -> ");
                if (!line.startsWith(" ")) {
                    String mojang = line.substring(0, arrow), jar = line.substring(arrow + 4, line.length() - 1);
                    toJar.put(mojang, jar);
                    toMojang.put(jar, mojang);
                    members.put(mojang, now = new ArrayList<>());
                } else {
                    String left = line.substring(0, arrow).trim();
                    left = left.substring(left.indexOf(' ') + 1);
                    int open = left.indexOf('(');
                    now.add(open < 0 ? new String[] {left, null, line.substring(arrow + 4)}
                        : new String[] {left.substring(0, open), left.substring(open + 1, left.indexOf(')')), line.substring(arrow + 4)});
                }
            }
        }

        String mojang(String jar) { return toMojang.getOrDefault(jar, jar); }

        boolean has(String type) {
            if (!plain) return toJar.containsKey(type);
            try { Decode.load(type); return true; } catch (ClassNotFoundException e) { return false; }
        }

        boolean has(String type, String member) {
            if (!plain) return members.getOrDefault(type, List.of()).stream().anyMatch(m -> m[0].equals(member));
            return Stream.of(load(type).getDeclaredMethods()).anyMatch(m -> m.getName().equals(member));
        }

        Class<?> load(String type) {
            switch (type) {
                case "int": return int.class;
                case "boolean": return boolean.class;
                default:
            }
            try { return Decode.load(toJar.getOrDefault(type, type)); } catch (ClassNotFoundException e) { throw new IllegalStateException("the client has no " + type); }
        }

        Field field(String type, String name) {
            try {
                String real = plain ? name : members.get(type).stream().filter(m -> m[1] == null && m[0].equals(name)).findFirst().orElseThrow()[2];
                Field f = load(type).getDeclaredField(real);
                f.setAccessible(true);
                return f;
            } catch (NoSuchFieldException | NoSuchElementException e) { throw new IllegalStateException("the client has no " + type + "." + name); }
        }

        Field first(String type, String... wanted) {
            for (int i = 0; ; i++) {
                try { return field(type, wanted[i]); } catch (IllegalStateException e) { if (i + 1 == wanted.length) throw e; }
            }
        }

        Method method(String type, String name, String... params) {
            return known.computeIfAbsent(type + "." + name + String.join(",", params), k -> {
                try {
                    String list = String.join(",", params);
                    String real = plain ? name : members.get(type).stream().filter(m -> list.equals(m[1]) && m[0].equals(name)).findFirst().orElseThrow()[2];
                    Method m = load(type).getDeclaredMethod(real, Stream.of(params).map(this::load).toArray(Class[]::new));
                    m.setAccessible(true);
                    return m;
                } catch (NoSuchMethodException | NoSuchElementException e) { throw new IllegalStateException("the client has no " + k); }
            });
        }

        // The one method of this name with `count` parameters.
        Method any(String type, String name, int count) {
            if (plain) {
                Method m = Stream.of(load(type).getDeclaredMethods()).filter(x -> x.getName().equals(name) && x.getParameterCount() == count).findFirst().orElseThrow();
                m.setAccessible(true);
                return m;
            }
            for (String[] m : members.get(type)) if (m[0].equals(name) && m[1] != null && m[1].split(",").length == count) return method(type, name, m[1].split(","));
            throw new IllegalStateException("the client has no " + type + "." + name);
        }
    }
}
