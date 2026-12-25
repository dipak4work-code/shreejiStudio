package com.reelsscheduler.support;

import java.util.Base64;

import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

/**
 * Base class: the full application on a random port, against a real PostgreSQL. Tests talk to
 * it over HTTP with {@link HttpTestClient}, exactly like the dashboard does.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
public abstract class IntegrationTest {

    public static final String OWNER_EMAIL = "owner@example.test";
    public static final String OWNER_PASSWORD = "correct horse battery staple";
    public static final String DASHBOARD_ORIGIN = "http://localhost:5173";

    @LocalServerPort
    protected int port;

    @DynamicPropertySource
    static void properties(DynamicPropertyRegistry r) {
        TestDatabase.start();
        r.add("spring.datasource.url", TestDatabase::url);
        r.add("spring.datasource.username", TestDatabase::username);
        r.add("spring.datasource.password", TestDatabase::password);
        r.add("app.encryption-key", () -> Base64.getEncoder().encodeToString("0123456789abcdef0123456789abcdef".getBytes()));
        r.add("app.owner.email", () -> OWNER_EMAIL);
        r.add("app.owner.password", () -> OWNER_PASSWORD);
        r.add("app.cors-allowed-origins", () -> DASHBOARD_ORIGIN);
        r.add("server.servlet.session.cookie.secure", () -> "false"); // plain http in tests
    }

    protected HttpTestClient client() {
        return new HttpTestClient("http://localhost:" + port);
    }
}
