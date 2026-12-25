package com.reelsscheduler.content;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.core.io.ClassPathResource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * The website's content model (src/main/resources/content/schema.json). It drives server-side
 * validation, the admin panel's forms, and where the site build writes each entry.
 */
@Component
public class ContentSchema {

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Option(String value, String label) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record FieldDef(
            String name, String label, String type, boolean required, String hint,
            Integer min, Integer max, String pattern, String patternMessage,
            List<Option> options, List<FieldDef> fields, FieldDef item, String collection,
            @JsonProperty("default") JsonNode defaultValue, boolean collapsed, String titleField) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BodyDef(String label, boolean required) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record OutputDef(String path, String format) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CollectionDef(
            String name, String label, String labelSingular, String group, String kind, String description,
            String titleField, String imageField, BodyDef body, String orderField, OutputDef output,
            boolean ownerOnly, List<FieldDef> fields) {

        public boolean single() {
            return "single".equals(kind);
        }
    }

    private final ObjectNode resolved;
    private final Map<String, CollectionDef> collections = new LinkedHashMap<>();

    public ContentSchema(ObjectMapper mapper) throws IOException {
        ObjectNode raw;
        try (InputStream in = new ClassPathResource("content/schema.json").getInputStream()) {
            raw = (ObjectNode) mapper.readTree(in);
        }
        this.resolved = resolve(raw);
        for (JsonNode c : resolved.get("collections")) {
            CollectionDef def = mapper.treeToValue(c, CollectionDef.class);
            collections.put(def.name(), def);
        }
    }

    /** Expands "fieldsFrom"/"extraFields" and named option lists such as "categories". */
    private static ObjectNode resolve(ObjectNode raw) {
        ObjectNode out = raw.deepCopy();
        JsonNode groups = out.get("fieldGroups");
        ArrayNode categories = (ArrayNode) out.get("categories");
        for (JsonNode node : out.get("collections")) {
            ObjectNode c = (ObjectNode) node;
            if (c.has("fieldsFrom")) {
                ArrayNode fields = ((ArrayNode) groups.get(c.get("fieldsFrom").asString())).deepCopy();
                if (c.has("extraFields")) c.get("extraFields").forEach(f -> fields.add(f.deepCopy()));
                c.set("fields", fields);
                c.remove("fieldsFrom");
                c.remove("extraFields");
            }
            resolveOptions(c.get("fields"), categories);
        }
        out.remove("fieldGroups");
        return out;
    }

    private static void resolveOptions(JsonNode fields, ArrayNode categories) {
        if (fields == null) return;
        for (JsonNode f : fields) {
            ObjectNode field = (ObjectNode) f;
            JsonNode opts = field.get("options");
            if (opts != null && opts.isString() && "categories".equals(opts.asString())) field.set("options", categories.deepCopy());
            resolveOptions(field.get("fields"), categories);
            if (field.has("item")) {
                ObjectNode item = (ObjectNode) field.get("item");
                resolveOptions(item.get("fields"), categories);
            }
        }
    }

    public CollectionDef get(String name) {
        CollectionDef c = collections.get(name);
        if (c == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Unknown section: " + name);
        return c;
    }

    public List<CollectionDef> all() {
        return new ArrayList<>(collections.values());
    }

    /** The resolved schema as JSON, for the admin panel. */
    public JsonNode json() {
        return resolved;
    }
}
