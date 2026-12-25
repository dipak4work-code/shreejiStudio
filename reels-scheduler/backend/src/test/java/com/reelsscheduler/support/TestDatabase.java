package com.reelsscheduler.support;

import java.io.IOException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.postgresql.PostgreSQLContainer;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;

/**
 * One real PostgreSQL 18 for the whole test run:
 * <ul>
 *   <li>Testcontainers ({@code postgres:18-alpine}) when Docker is available;</li>
 *   <li>otherwise an embedded PostgreSQL process (zonky), so tests also run on machines without Docker.</li>
 * </ul>
 * Force a mode with the environment variable {@code TEST_DB=docker|embedded}.
 */
public final class TestDatabase {

    private static final Logger log = LoggerFactory.getLogger(TestDatabase.class);

    private static String url;
    private static String username;
    private static String password;
    private static String mode;

    private TestDatabase() {}

    public static synchronized void start() {
        if (url != null) return;
        String requested = System.getenv().getOrDefault("TEST_DB", "auto");
        boolean useDocker = switch (requested) {
            case "docker" -> true;
            case "embedded" -> false;
            default -> dockerAvailable();
        };
        if (useDocker) {
            PostgreSQLContainer pg = new PostgreSQLContainer("postgres:18-alpine");
            pg.start();
            url = pg.getJdbcUrl();
            username = pg.getUsername();
            password = pg.getPassword();
            mode = "Testcontainers";
            Runtime.getRuntime().addShutdownHook(new Thread(pg::stop));
        } else {
            try {
                EmbeddedPostgres pg = EmbeddedPostgres.builder().start();
                url = pg.getJdbcUrl("postgres", "postgres");
                username = "postgres";
                password = "";
                mode = "embedded PostgreSQL";
                Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                    try { pg.close(); } catch (IOException ignored) { }
                }));
            } catch (IOException e) {
                throw new IllegalStateException("Could not start embedded PostgreSQL", e);
            }
        }
        log.info("Integration tests use {} at {}", mode, url);
    }

    private static boolean dockerAvailable() {
        try {
            return DockerClientFactory.instance().isDockerAvailable();
        } catch (Throwable t) {
            return false;
        }
    }

    public static String url() { return url; }
    public static String username() { return username; }
    public static String password() { return password; }
    public static String mode() { return mode; }
}
