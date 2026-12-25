package com.reelsscheduler.audit;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "audit_log")
public class AuditLog {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private Instant occurredAt;
    private UUID actorId;
    private String actorEmail;
    private String action;
    private String targetType;
    private String targetId;

    @JdbcTypeCode(SqlTypes.JSON)
    private Map<String, Object> details;

    private String ipAddress;

    protected AuditLog() {}

    public AuditLog(UUID actorId, String actorEmail, String action, String targetType, String targetId,
            Map<String, Object> details, String ipAddress) {
        this.occurredAt = Instant.now();
        this.actorId = actorId;
        this.actorEmail = actorEmail;
        this.action = action;
        this.targetType = targetType;
        this.targetId = targetId;
        this.details = details;
        this.ipAddress = ipAddress;
    }

    public Long getId() { return id; }
    public Instant getOccurredAt() { return occurredAt; }
    public UUID getActorId() { return actorId; }
    public String getActorEmail() { return actorEmail; }
    public String getAction() { return action; }
    public String getTargetType() { return targetType; }
    public String getTargetId() { return targetId; }
    public Map<String, Object> getDetails() { return details; }
    public String getIpAddress() { return ipAddress; }
}
