package com.reelsscheduler.media;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.text.Normalizer;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import javax.imageio.ImageIO;
import javax.imageio.ImageReader;
import javax.imageio.stream.ImageInputStream;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

import com.reelsscheduler.audit.AuditService;

/** Photo uploads for the website: type sniffing, size limits, dimensions, safe names. */
@Service
public class MediaService {

    public static final long MAX_BYTES = 25L * 1024 * 1024;
    private static final Map<String, String> EXT = Map.of("image/jpeg", "jpg", "image/png", "png", "image/webp", "webp");

    private final MediaAssetRepository repo;
    private final MediaStorage storage;
    private final AuditService audit;
    private final JdbcTemplate jdbc;
    private final String publicBaseUrl;

    public MediaService(MediaAssetRepository repo, MediaStorage storage, AuditService audit, JdbcTemplate jdbc,
            @Value("${app.public-base-url:http://localhost:8085}") String publicBaseUrl) {
        this.repo = repo;
        this.storage = storage;
        this.audit = audit;
        this.jdbc = jdbc;
        this.publicBaseUrl = publicBaseUrl.replaceAll("/+$", "");
    }

    public record MediaView(UUID id, String url, String filename, String originalName, String contentType,
            long sizeBytes, Integer width, Integer height, String defaultAlt, String createdAt) {}

    public MediaView view(MediaAsset m) {
        return new MediaView(m.getId(), url(m), m.getFilename(), m.getOriginalName(), m.getContentType(), m.getSizeBytes(),
                m.getWidth(), m.getHeight(), m.getDefaultAlt(), m.getCreatedAt() == null ? null : m.getCreatedAt().toString());
    }

    public String url(MediaAsset m) {
        return publicBaseUrl + "/media/" + m.getId() + "/" + m.getFilename();
    }

    @Transactional
    public MediaView upload(MultipartFile file, String alt, UUID userId) throws IOException {
        if (file == null || file.isEmpty()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Please choose a file to upload.");
        if (file.getSize() > MAX_BYTES) {
            throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "That file is over 25 MB. Please export a smaller JPEG (around 2500 px on the long side is plenty).");
        }
        byte[] bytes = file.getBytes();
        String type = sniff(bytes);
        if (type == null) {
            throw new ResponseStatusException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Only JPEG, PNG or WebP photos can be uploaded.");
        }
        int[] dims = dimensions(bytes, type);
        UUID key = UUID.randomUUID();
        String filename = safeName(file.getOriginalFilename(), key, EXT.get(type));
        String storageKey = "images/" + key + "." + EXT.get(type);
        storage.put(storageKey, new ByteArrayInputStream(bytes), bytes.length, type);
        MediaAsset saved = repo.save(new MediaAsset(storageKey, filename, file.getOriginalFilename(), type, bytes.length,
                dims == null ? null : dims[0], dims == null ? null : dims[1], blankToNull(alt), userId));
        audit.record("MEDIA_UPLOADED", "MEDIA", saved.getId(), Map.of("filename", filename));
        return view(saved);
    }

    @Transactional
    public MediaView updateAlt(UUID id, String alt) {
        MediaAsset m = find(id);
        m.setDefaultAlt(blankToNull(alt));
        return view(m);
    }

    /** Refuses to delete a photo that is still used by any content entry. */
    @Transactional
    public void delete(UUID id) throws IOException {
        MediaAsset m = find(id);
        Integer uses = jdbc.queryForObject("select count(*) from content_entry where data::text like ?", Integer.class, "%" + id + "%");
        if (uses != null && uses > 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                    "This photo is used on the website (" + uses + (uses == 1 ? " place" : " places") + "). Remove it there first.");
        }
        repo.delete(m);
        storage.delete(m.getStorageKey());
        audit.record("MEDIA_DELETED", "MEDIA", id, Map.of("filename", m.getFilename()));
    }

    public MediaAsset find(UUID id) {
        return repo.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Photo not found."));
    }

    public InputStream open(MediaAsset m) throws IOException {
        return storage.get(m.getStorageKey());
    }

    /** Detects the real file type from its first bytes (never trusts the name or header). */
    static String sniff(byte[] b) {
        if (b.length >= 3 && (b[0] & 0xff) == 0xFF && (b[1] & 0xff) == 0xD8 && (b[2] & 0xff) == 0xFF) return "image/jpeg";
        if (b.length >= 8 && (b[0] & 0xff) == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "image/png";
        if (b.length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "image/webp";
        return null;
    }

    /** Width/height without decoding the whole image (keeps memory low for large photos). */
    static int[] dimensions(byte[] b, String type) {
        if ("image/webp".equals(type)) return webpDimensions(b);
        try (ImageInputStream in = ImageIO.createImageInputStream(new ByteArrayInputStream(b))) {
            Iterator<ImageReader> readers = ImageIO.getImageReaders(in);
            if (!readers.hasNext()) return null;
            ImageReader r = readers.next();
            try {
                r.setInput(in);
                return new int[] { r.getWidth(0), r.getHeight(0) };
            } finally {
                r.dispose();
            }
        } catch (IOException e) {
            return null;
        }
    }

    static int[] webpDimensions(byte[] b) {
        if (b.length < 30) return null;
        String chunk = new String(b, 12, 4, java.nio.charset.StandardCharsets.US_ASCII);
        return switch (chunk) {
            case "VP8X" -> new int[] { 1 + u24(b, 24), 1 + u24(b, 27) };
            case "VP8 " -> new int[] { (u16(b, 26) & 0x3fff), (u16(b, 28) & 0x3fff) };
            case "VP8L" -> {
                int bits = (b[21] & 0xff) | (b[22] & 0xff) << 8 | (b[23] & 0xff) << 16 | (b[24] & 0xff) << 24;
                yield new int[] { (bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1 };
            }
            default -> null;
        };
    }

    private static int u16(byte[] b, int o) { return (b[o] & 0xff) | (b[o + 1] & 0xff) << 8; }
    private static int u24(byte[] b, int o) { return (b[o] & 0xff) | (b[o + 1] & 0xff) << 8 | (b[o + 2] & 0xff) << 16; }

    /** "Bride & Groom (final).JPG" → "bride-groom-final-1a2b3c.jpg" */
    static String safeName(String original, UUID id, String ext) {
        String base = original == null ? "photo" : Path.of(original).getFileName().toString().replaceAll("\\.[^.]*$", "");
        base = Normalizer.normalize(base, Normalizer.Form.NFD).replaceAll("\\p{M}", "")
                .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("(^-|-$)", "");
        if (base.isEmpty()) base = "photo";
        if (base.length() > 60) base = base.substring(0, 60).replaceAll("-$", "");
        return base + "-" + id.toString().substring(0, 6) + "." + ext;
    }

    private static String blankToNull(String s) {
        return s == null || s.isBlank() ? null : s.strip();
    }

    static boolean unused(Path p) throws IOException { return Files.exists(p); }
}
