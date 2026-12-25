package com.reelsscheduler.content;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.BiPredicate;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import com.reelsscheduler.content.ContentSchema.CollectionDef;
import com.reelsscheduler.content.ContentSchema.FieldDef;

/**
 * Validates entry data against the schema and returns a cleaned copy: unknown fields are dropped,
 * strings trimmed, empty optional values removed, defaults filled in. Errors are keyed by path
 * (e.g. {@code gallery[2].alt}) with plain-language messages for the admin panel.
 */
public final class ContentValidator {

    public static final int MIN_ALT_LENGTH = 8;

    public record Result(Map<String, Object> data, String body, Map<String, String> errors) {
        public boolean ok() {
            return errors.isEmpty();
        }
    }

    private final Predicate<UUID> mediaExists;
    private final BiPredicate<String, String> entryExists; // (collection, slug)
    private final Map<String, String> errors = new LinkedHashMap<>();

    private ContentValidator(Predicate<UUID> mediaExists, BiPredicate<String, String> entryExists) {
        this.mediaExists = mediaExists;
        this.entryExists = entryExists;
    }

    public static Result validate(CollectionDef c, Map<String, Object> data, String body,
            Predicate<UUID> mediaExists, BiPredicate<String, String> entryExists) {
        ContentValidator v = new ContentValidator(mediaExists, entryExists);
        Map<String, Object> clean = v.object(c.fields(), data == null ? Map.of() : data, "");
        String cleanBody = body == null || body.isBlank() ? null : body.strip();
        if (c.body() != null) {
            if (c.body().required() && cleanBody == null) v.errors.put("body", c.body().label() + " is required.");
        } else {
            cleanBody = null;
        }
        return new Result(clean, cleanBody, v.errors);
    }

    private Map<String, Object> object(List<FieldDef> fields, Map<?, ?> input, String prefix) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (FieldDef f : fields) {
            Object value = field(f, input.get(f.name()), prefix + f.name());
            if (value != null) out.put(f.name(), value);
        }
        return out;
    }

    private Object field(FieldDef f, Object raw, String path) {
        Object v = switch (f.type()) {
            case "string", "text", "markdown" -> string(f, raw, path);
            case "number" -> number(f, raw, path);
            case "boolean" -> raw instanceof Boolean b ? b : defaultBoolean(f);
            case "select" -> select(f, raw, path);
            case "date" -> date(f, raw, path);
            case "image" -> image(f, raw, path);
            case "relation" -> relation(f, raw, path);
            case "list" -> list(f, raw, path);
            case "object" -> objectField(f, raw, path);
            default -> throw new IllegalStateException("Unknown field type " + f.type());
        };
        return v;
    }

    private void require(FieldDef f, Object value, String path) {
        if (f.required() && value == null && !errors.containsKey(path)) {
            errors.put(path, label(f) + " is required.");
        }
    }

    private String string(FieldDef f, Object raw, String path) {
        String s = raw == null ? null : String.valueOf(raw).strip();
        if (s != null && s.isEmpty()) s = null;
        if (s == null) {
            if (f.defaultValue() != null && f.defaultValue().isString()) return f.defaultValue().asString();
            require(f, null, path);
            return null;
        }
        if (f.min() != null && s.length() < f.min()) errors.put(path, label(f) + " needs at least " + f.min() + " characters.");
        if (f.max() != null && s.length() > f.max()) errors.put(path, label(f) + " must be " + f.max() + " characters or fewer (now " + s.length() + ").");
        if (f.pattern() != null && !Pattern.compile(f.pattern()).matcher(s).matches()) {
            errors.put(path, f.patternMessage() != null ? f.patternMessage() : label(f) + " is not in the expected format.");
        }
        return s;
    }

    private Number number(FieldDef f, Object raw, String path) {
        Number n = null;
        if (raw instanceof Number num) n = num;
        else if (raw instanceof String s && !s.isBlank()) {
            try { n = Double.parseDouble(s.strip()); } catch (NumberFormatException e) { errors.put(path, label(f) + " must be a number."); return null; }
        }
        require(f, n, path);
        return n;
    }

    private Boolean defaultBoolean(FieldDef f) {
        return f.defaultValue() != null && f.defaultValue().isBoolean() ? f.defaultValue().asBoolean() : Boolean.FALSE;
    }

    private String select(FieldDef f, Object raw, String path) {
        String s = raw == null || String.valueOf(raw).isBlank() ? null : String.valueOf(raw);
        if (s == null && f.defaultValue() != null && f.defaultValue().isString()) s = f.defaultValue().asString();
        if (s == null) { require(f, null, path); return null; }
        String chosen = s;
        if (f.options() == null || f.options().stream().noneMatch(o -> o.value().equals(chosen))) {
            errors.put(path, "Please choose one of the options for " + label(f) + ".");
        }
        return s;
    }

    private String date(FieldDef f, Object raw, String path) {
        String s = raw == null || String.valueOf(raw).isBlank() ? null : String.valueOf(raw).strip();
        if (s == null) { require(f, null, path); return null; }
        if (s.length() > 10) s = s.substring(0, 10); // accept full ISO timestamps
        try {
            LocalDate.parse(s);
        } catch (DateTimeParseException e) {
            errors.put(path, label(f) + " must be a date (YYYY-MM-DD).");
        }
        return s;
    }

    private Map<String, Object> image(FieldDef f, Object raw, String path) {
        if (!(raw instanceof Map<?, ?> m) || m.get("mediaId") == null || String.valueOf(m.get("mediaId")).isBlank()) {
            require(f, null, path);
            return null;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        UUID id;
        try {
            id = UUID.fromString(String.valueOf(m.get("mediaId")));
        } catch (IllegalArgumentException e) {
            errors.put(path, "Please choose a photo for " + label(f) + ".");
            return null;
        }
        if (!mediaExists.test(id)) errors.put(path, "The photo for " + label(f) + " no longer exists. Please choose another.");
        out.put("mediaId", id.toString());
        String alt = m.get("alt") == null ? "" : String.valueOf(m.get("alt")).strip();
        if (alt.length() < MIN_ALT_LENGTH) {
            errors.put(path + ".alt", "Describe the photo for people who can’t see it (at least " + MIN_ALT_LENGTH + " characters).");
        }
        out.put("alt", alt);
        String caption = m.get("caption") == null ? "" : String.valueOf(m.get("caption")).strip();
        if (!caption.isEmpty()) out.put("caption", caption);
        return out;
    }

    private String relation(FieldDef f, Object raw, String path) {
        String slug = raw == null || String.valueOf(raw).isBlank() ? null : String.valueOf(raw).strip();
        if (slug == null) { require(f, null, path); return null; }
        if (!entryExists.test(f.collection(), slug)) errors.put(path, "The linked item for " + label(f) + " no longer exists.");
        return slug;
    }

    private List<Object> list(FieldDef f, Object raw, String path) {
        List<?> in = raw instanceof List<?> l ? l : List.of();
        List<Object> out = new ArrayList<>();
        FieldDef item = f.item();
        for (int i = 0; i < in.size(); i++) {
            String p = path + "[" + i + "]";
            Object v = switch (item.type()) {
                case "string" -> {
                    String s = in.get(i) == null ? "" : String.valueOf(in.get(i)).strip();
                    yield s.isEmpty() ? null : s;
                }
                case "image" -> image(new FieldDef(item.name(), label(f), "image", true, null, null, null, null, null,
                        null, null, null, null, null, false, null), in.get(i), p);
                case "object" -> in.get(i) instanceof Map<?, ?> m ? object(item.fields(), m, p + ".") : null;
                default -> throw new IllegalStateException("Unsupported list item type " + item.type());
            };
            if (v != null) out.add(v);
        }
        if (f.required() && out.isEmpty()) errors.putIfAbsent(path, label(f) + " needs at least " + Math.max(1, f.min() == null ? 1 : f.min()) + ".");
        else if (f.min() != null && out.size() < f.min()) errors.putIfAbsent(path, label(f) + " needs at least " + f.min() + ".");
        if (f.max() != null && out.size() > f.max()) errors.putIfAbsent(path, label(f) + " can have at most " + f.max() + ".");
        return out;
    }

    private Map<String, Object> objectField(FieldDef f, Object raw, String path) {
        if (!(raw instanceof Map<?, ?> m) || isEmpty(m)) {
            if (!f.required()) return null;
            return object(f.fields(), Map.of(), path + ".");
        }
        Map<String, Object> out = object(f.fields(), m, path + ".");
        return out.isEmpty() && !f.required() ? null : out;
    }

    private static boolean isEmpty(Map<?, ?> m) {
        return m.values().stream().allMatch(v -> v == null || (v instanceof String s && s.isBlank())
                || (v instanceof List<?> l && l.isEmpty()));
    }

    private static String label(FieldDef f) {
        return f.label() == null ? f.name() : f.label();
    }
}
