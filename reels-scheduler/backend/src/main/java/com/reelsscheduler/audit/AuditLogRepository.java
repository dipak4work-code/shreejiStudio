package com.reelsscheduler.audit;

import java.util.List;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

public interface AuditLogRepository extends JpaRepository<AuditLog, Long> {

    List<AuditLog> findAllByOrderByOccurredAtDesc(Pageable pageable);

    List<AuditLog> findByActionOrderByOccurredAtDesc(String action);
}
