import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.network.syncher.EntityDataAccessor;
import net.minecraft.network.syncher.EntityDataSerializer;
import net.minecraft.network.syncher.EntityDataSerializers;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EntityType;
import net.minecraft.world.entity.ai.attributes.Attribute;
import net.minecraft.world.entity.ai.attributes.RangedAttribute;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.level.EmptyBlockGetter;
import net.minecraft.world.level.block.Block;
import net.minecraft.world.level.block.state.BlockState;

/**
 * Writes facts about a server jar's built-in registries that its data reports leave out, as JSON,
 * to the file named by its argument. tools/supplement/build.mjs reads it. Run it with the jar and
 * its libraries on the class path (tools/supplement/extract.mjs does):
 *
 *     java -cp <server jar and libraries> Extract.java <out.json>
 *
 * It calls vanilla's own methods at run time and reads field names by reflection. It contains no
 * code from the jar. {@link #bindComponents} follows Calcite's oracle/vanilla-adapter
 * RegistriesProbe.load (MIT).
 */
public final class Extract {
    private final StringBuilder out = new StringBuilder();

    public static void main(String[] args) throws Exception {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        bindComponents();
        Extract e = new Extract();
        e.run();
        Files.writeString(Path.of(args[0]), e.out.toString(), StandardCharsets.UTF_8);
    }

    private void run() throws Exception {
        out.append("{\n");
        out.append("\"game_version\": ").append(str(SharedConstants.getCurrentVersion().name())).append(",\n");
        out.append("\"protocol\": ").append(SharedConstants.getProtocolVersion()).append(",\n");
        out.append("\"data_version\": ").append(SharedConstants.getCurrentVersion().dataVersion().version()).append(",\n");
        serializers();
        entities();
        blocks();
        effects();
        attributes();
        out.append("\"end\": true\n}\n");
    }

    /**
     * Loads the vanilla data pack's registries and tags and binds items' default components, as a
     * server does when it starts: an item stack can't be made before, and the correct tool for a
     * block is read from its item's tool component and the block's tags.
     */
    @SuppressWarnings("unchecked")
    private static void bindComponents() throws ReflectiveOperationException {
        var repository = net.minecraft.server.packs.repository.ServerPacksSource.createVanillaTrustedRepository();
        var packs = new net.minecraft.server.WorldLoader.PackConfig(repository, net.minecraft.world.level.WorldDataConfiguration.DEFAULT, false, true).createResourceManager();
        var resources = packs.getSecond();
        var initial = net.minecraft.server.RegistryLayer.createRegistryAccess();
        var staticTags = net.minecraft.tags.TagLoader.loadTagsForExistingRegistries(resources, initial.getLayer(net.minecraft.server.RegistryLayer.STATIC));
        // The world layer and its registries were called WORLDGEN before 26.3.
        var worldLayer = (net.minecraft.server.RegistryLayer) staticField(net.minecraft.server.RegistryLayer.class, "WORLD", "WORLDGEN");
        var worldRegistries = (List<net.minecraft.resources.RegistryDataLoader.RegistryData<?>>)
            staticField(net.minecraft.resources.RegistryDataLoader.class, "WORLD_REGISTRIES", "WORLDGEN_REGISTRIES");
        var context = initial.getAccessForLoading(worldLayer);
        var contextRegistries = net.minecraft.tags.TagLoader.buildUpdatedLookups(context, staticTags);
        var world = net.minecraft.resources.RegistryDataLoader.load(resources, contextRegistries, worldRegistries, Runnable::run).join();
        staticTags.forEach(net.minecraft.core.Registry.PendingTags::apply);
        var layers = initial.replaceFrom(worldLayer, world);
        BuiltInRegistries.DATA_COMPONENT_INITIALIZERS.build(layers.compositeAccess()).forEach(net.minecraft.core.component.DataComponentInitializers.PendingComponents::apply);
    }

    private static Object staticField(Class<?> owner, String... names) throws ReflectiveOperationException {
        for (String name : names) {
            try {
                return owner.getField(name).get(null);
            } catch (NoSuchFieldException e) {
                // Try the next name.
            }
        }
        throw new NoSuchFieldException(owner.getName() + "." + String.join("/", names));
    }

    /** Entity data serializers by ID, each by its field name in EntityDataSerializers. */
    private void serializers() throws IllegalAccessException {
        Map<Integer, String> byId = new TreeMap<>();
        for (Field f : EntityDataSerializers.class.getDeclaredFields()) {
            if (!Modifier.isStatic(f.getModifiers()) || !EntityDataSerializer.class.isAssignableFrom(f.getType())) {
                continue;
            }
            f.setAccessible(true);
            int id = EntityDataSerializers.getSerializedId((EntityDataSerializer<?>) f.get(null));
            if (id < 0) {
                continue;
            }
            if (byId.put(id, f.getName()) != null) {
                throw new IllegalStateException("two serializers with ID " + id);
            }
        }
        out.append("\"entity_data_serializers\": [");
        int i = 0;
        for (var e : byId.entrySet()) {
            if (e.getKey() != i) {
                throw new IllegalStateException("serializer IDs are not contiguous at " + i);
            }
            out.append(i == 0 ? "" : ", ").append(str(e.getValue()));
            i++;
        }
        out.append("],\n");
    }

    private void entities() throws Exception {
        // The entity class of each type, from the generic type of the static field that holds it.
        Map<EntityType<?>, Class<?>> classes = new java.util.HashMap<>();
        for (Class<?> holder : entityTypeHolders()) {
            for (Field f : holder.getFields()) {
                if (f.getType() == EntityType.class && Modifier.isStatic(f.getModifiers())
                        && f.getGenericType() instanceof ParameterizedType p) {
                    classes.put((EntityType<?>) f.get(null), (Class<?>) p.getActualTypeArguments()[0]);
                }
            }
        }
        out.append("\"entities\": [\n");
        int t = 0;
        for (EntityType<?> type : BuiltInRegistries.ENTITY_TYPE) {
            Class<?> cls = classes.get(type);
            if (cls == null) {
                throw new IllegalStateException("no class for " + BuiltInRegistries.ENTITY_TYPE.getKey(type));
            }
            List<String> chain = new ArrayList<>();
            for (Class<?> c = cls; c != null && c != Object.class; c = c.getSuperclass()) {
                chain.add(c.getName());
            }
            List<String> interfaces = new ArrayList<>();
            collectInterfaces(cls, interfaces);
            Map<Integer, String> data = new TreeMap<>();
            Map<Integer, Integer> serializer = new TreeMap<>();
            for (Class<?> c = cls; Entity.class.isAssignableFrom(c); c = c.getSuperclass()) {
                for (Field f : c.getDeclaredFields()) {
                    if (f.getType() != EntityDataAccessor.class || !Modifier.isStatic(f.getModifiers())) {
                        continue;
                    }
                    f.setAccessible(true);
                    EntityDataAccessor<?> a = (EntityDataAccessor<?>) f.get(null);
                    if (data.put(a.id(), f.getName()) != null) {
                        throw new IllegalStateException("two data fields with ID " + a.id() + " in " + cls.getName());
                    }
                    serializer.put(a.id(), EntityDataSerializers.getSerializedId(a.serializer()));
                }
            }
            var dim = type.getDimensions();
            out.append(t == 0 ? "  " : ",\n  ");
            out.append("{\"id\": ").append(BuiltInRegistries.ENTITY_TYPE.getId(type));
            out.append(", \"name\": ").append(str(BuiltInRegistries.ENTITY_TYPE.getKey(type).getPath()));
            out.append(", \"width\": ").append(dim.width());
            out.append(", \"height\": ").append(dim.height());
            out.append(", \"category\": ").append(str(type.getCategory().name()));
            out.append(", \"description\": ").append(str(type.getDescriptionId()));
            out.append(", \"classes\": ").append(strs(chain));
            out.append(", \"interfaces\": ").append(strs(interfaces));
            out.append(", \"data\": ").append(strs(new ArrayList<>(data.values())));
            out.append(", \"data_ids\": ").append(data.keySet());
            out.append(", \"data_serializers\": ").append(serializer.values());
            out.append("}");
            t++;
        }
        out.append("\n],\n");
    }

    /** The classes whose static fields hold the entity types: EntityTypes, or EntityType itself in older versions. */
    private static List<Class<?>> entityTypeHolders() {
        List<Class<?>> holders = new ArrayList<>();
        holders.add(EntityType.class);
        try {
            holders.add(Class.forName("net.minecraft.world.entity.EntityTypes"));
        } catch (ClassNotFoundException e) {
            // Before 26.2 the fields are on EntityType.
        }
        return holders;
    }

    private static void collectInterfaces(Class<?> c, List<String> out) {
        for (; c != null; c = c.getSuperclass()) {
            for (Class<?> i : c.getInterfaces()) {
                if (!out.contains(i.getName())) {
                    out.add(i.getName());
                    collectInterfaces(i, out);
                }
            }
        }
    }

    private void blocks() {
        List<Item> items = new ArrayList<>();
        for (Item item : BuiltInRegistries.ITEM) {
            items.add(item);
        }
        out.append("\"blocks\": [\n");
        int n = 0;
        for (Block block : BuiltInRegistries.BLOCK) {
            BlockState s = block.defaultBlockState();
            out.append(n == 0 ? "  " : ",\n  ");
            out.append("{\"name\": ").append(str(BuiltInRegistries.BLOCK.getKey(block).getPath()));
            out.append(", \"hardness\": ").append(block.defaultDestroyTime());
            out.append(", \"resistance\": ").append(block.getExplosionResistance());
            out.append(", \"can_occlude\": ").append(s.canOcclude());
            out.append(", \"light_emission\": ").append(s.getLightEmission());
            out.append(", \"light_dampening\": ").append(s.getLightDampening());
            out.append(", \"collision_empty\": ").append(s.getCollisionShape(EmptyBlockGetter.INSTANCE, BlockPos.ZERO).isEmpty());
            out.append(", \"requires_tool\": ").append(s.requiresCorrectToolForDrops());
            out.append(", \"item\": ").append(str(BuiltInRegistries.ITEM.getKey(block.asItem()).getPath()));
            out.append(", \"description\": ").append(str(block.getDescriptionId()));
            out.append(", \"loot_table\": ").append(block.getLootTable().map(k -> str(k.identifier().getPath())).orElse("null"));
            List<Integer> tools = new ArrayList<>();
            if (s.requiresCorrectToolForDrops()) {
                for (Item item : items) {
                    if (new ItemStack(item).isCorrectToolForDrops(s)) {
                        tools.add(BuiltInRegistries.ITEM.getId(item));
                    }
                }
            }
            out.append(", \"correct_tools\": ").append(tools);
            out.append("}");
            n++;
        }
        out.append("\n],\n");
    }

    private void effects() {
        out.append("\"effects\": [\n");
        int n = 0;
        for (MobEffect effect : BuiltInRegistries.MOB_EFFECT) {
            out.append(n == 0 ? "  " : ",\n  ");
            out.append("{\"id\": ").append(BuiltInRegistries.MOB_EFFECT.getId(effect));
            out.append(", \"name\": ").append(str(BuiltInRegistries.MOB_EFFECT.getKey(effect).getPath()));
            out.append(", \"category\": ").append(str(effect.getCategory().name()));
            out.append(", \"description\": ").append(str(effect.getDescriptionId()));
            out.append(", \"color\": ").append(effect.getColor());
            out.append("}");
            n++;
        }
        out.append("\n],\n");
    }

    private void attributes() {
        out.append("\"attributes\": [\n");
        int n = 0;
        for (Attribute a : BuiltInRegistries.ATTRIBUTE) {
            out.append(n == 0 ? "  " : ",\n  ");
            out.append("{\"id\": ").append(BuiltInRegistries.ATTRIBUTE.getId(a));
            out.append(", \"name\": ").append(str(BuiltInRegistries.ATTRIBUTE.getKey(a).getPath()));
            out.append(", \"default\": ").append(a.getDefaultValue());
            if (a instanceof RangedAttribute r) {
                out.append(", \"min\": ").append(r.getMinValue()).append(", \"max\": ").append(r.getMaxValue());
            }
            out.append("}");
            n++;
        }
        out.append("\n],\n");
    }

    private static String str(String s) {
        return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\"";
    }

    private static String strs(List<String> l) {
        StringBuilder b = new StringBuilder("[");
        for (int i = 0; i < l.size(); i++) {
            b.append(i == 0 ? "" : ", ").append(str(l.get(i)));
        }
        return b.append("]").toString();
    }
}
