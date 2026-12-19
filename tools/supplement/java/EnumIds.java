import io.netty.buffer.ByteBuf;
import io.netty.buffer.Unpooled;
import java.io.PrintStream;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;
import net.minecraft.SharedConstants;
import net.minecraft.network.codec.StreamEncoder;
import net.minecraft.server.Bootstrap;

/**
 * Prints, for each enum class named in its arguments, the bytes that the class's own static
 * StreamCodec fields write for each constant, as JSON lines:
 *
 *     {"class":"...","field":"STREAM_CODEC","values":{"CONSTANT":"hex",...}}
 *
 * Run it with the jar and its libraries on the class path (tools/supplement/enumids.mjs does):
 *
 *     java -cp <server jar and libraries> EnumIds.java <class>...
 *
 * It calls vanilla's own encoders at run time. It contains no code from the jar. A field whose
 * codec needs more than a plain ByteBuf (a registry-aware one) prints its error instead.
 */
public final class EnumIds {
  public static void main(String[] args) throws Exception {
    // Bootstrap sends System.out to the log, so keep the real one.
    PrintStream out = System.out;
    SharedConstants.tryDetectVersion();
    Bootstrap.bootStrap();
    for (String name : args) {
      Class<?> c;
      try {
        c = Class.forName(name.replace('/', '.'));
      } catch (ClassNotFoundException e) {
        out.println("{\"class\":\"" + name + "\",\"error\":\"not found\"}");
        continue;
      }
      Object[] constants = c.getEnumConstants();
      if (constants == null) {
        out.println("{\"class\":\"" + name + "\",\"error\":\"not an enum\"}");
        continue;
      }
      for (Field f : c.getDeclaredFields()) {
        if (!Modifier.isStatic(f.getModifiers()) || !StreamEncoder.class.isAssignableFrom(f.getType())) continue;
        f.setAccessible(true);
        @SuppressWarnings("unchecked")
        StreamEncoder<ByteBuf, Object> codec = (StreamEncoder<ByteBuf, Object>) f.get(null);
        List<String> parts = new ArrayList<>();
        String error = null;
        for (Object k : constants) {
          ByteBuf buf = Unpooled.buffer();
          try {
            codec.encode(buf, k);
          } catch (RuntimeException e) {
            error = e.getClass().getSimpleName();
            break;
          }
          byte[] bytes = new byte[buf.readableBytes()];
          buf.readBytes(bytes);
          StringBuilder hex = new StringBuilder();
          for (byte b : bytes) hex.append(String.format("%02x", b));
          parts.add("\"" + ((Enum<?>) k).name() + "\":\"" + hex + "\"");
        }
        out.println("{\"class\":\"" + name + "\",\"field\":\"" + f.getName() + "\","
            + (error != null ? "\"error\":\"" + error + "\"" : "\"values\":{" + String.join(",", parts) + "}") + "}");
      }
    }
  }
}
