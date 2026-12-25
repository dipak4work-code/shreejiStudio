package com.reelsscheduler.media;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;

@Entity
@Table(name = "media_asset")
public class MediaAsset {

    @Id
    @GeneratedValue(strategy = GenerationType.UUID)
    private UUID id;

    private String storageKey;
    private String filename;
    private String originalName;
    private String contentType;
    private long sizeBytes;
    private Integer width;
    private Integer height;
    private String defaultAlt;
    private UUID uploadedBy;
    private Instant createdAt;
    private Instant updatedAt;

    protected MediaAsset() {}

    public MediaAsset(String storageKey, String filename, String originalName, String contentType, long sizeBytes,
            Integer width, Integer height, String defaultAlt, UUID uploadedBy) {
        this.storageKey = storageKey;
        this.filename = filename;
        this.originalName = originalName;
        this.contentType = contentType;
        this.sizeBytes = sizeBytes;
        this.width = width;
        this.height = height;
        this.defaultAlt = defaultAlt;
        this.uploadedBy = uploadedBy;
    }

    @PrePersist
    void onCreate() {
        createdAt = updatedAt = Instant.now();
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public UUID getId() { return id; }
    public String getStorageKey() { return storageKey; }
    public String getFilename() { return filename; }
    public String getOriginalName() { return originalName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public Integer getWidth() { return width; }
    public Integer getHeight() { return height; }
    public String getDefaultAlt() { return defaultAlt; }
    public Instant getCreatedAt() { return createdAt; }
    public void setDefaultAlt(String defaultAlt) { this.defaultAlt = defaultAlt; }
}
