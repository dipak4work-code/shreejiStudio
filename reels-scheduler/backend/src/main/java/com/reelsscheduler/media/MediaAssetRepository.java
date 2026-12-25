package com.reelsscheduler.media;

import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface MediaAssetRepository extends JpaRepository<MediaAsset, UUID> {

    @Query("""
            select m from MediaAsset m
            where :q is null or lower(m.filename) like lower(concat('%', :q, '%'))
               or lower(coalesce(m.originalName, '')) like lower(concat('%', :q, '%'))
               or lower(coalesce(m.defaultAlt, '')) like lower(concat('%', :q, '%'))
            order by m.createdAt desc
            """)
    List<MediaAsset> search(String q, Pageable pageable);
}
