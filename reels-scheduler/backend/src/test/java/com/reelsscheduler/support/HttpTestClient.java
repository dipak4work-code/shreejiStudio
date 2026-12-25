package com.reelsscheduler.support;

import java.io.IOException;
import java.net.CookieManager;
import java.net.CookiePolicy;
import java.net.HttpCookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.Map;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * A browser-like client: keeps cookies (session + XSRF-TOKEN) and sends the CSRF header on
 * unsafe requests, as the dashboard will.
 */
public final class HttpTestClient {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private final String base;
    private final CookieManager cookies = new CookieManager(null, CookiePolicy.ACCEPT_ALL);
    private final HttpClient http;

    public HttpTestClient(String base) {
        this.base = base;
        this.http = HttpClient.newBuilder().cookieHandler(cookies).followRedirects(HttpClient.Redirect.NEVER).build();
    }

    public record Response(int status, String body, HttpResponse<String> raw) {
        public JsonNode json() {
            return JSON.readTree(body);
        }
        public String header(String name) {
            return raw.headers().firstValue(name).orElse(null);
        }
    }

    /** Fetches the CSRF cookie (like the dashboard does on start). */
    public HttpTestClient primeCsrf() {
        get("/api/auth/csrf");
        return this;
    }

    public Response get(String path) {
        return send(HttpRequest.newBuilder(URI.create(base + path)).GET(), false, Map.of());
    }

    public Response post(String path, Object body) {
        return post(path, body, true);
    }

    public Response post(String path, Object body, boolean withCsrf) {
        String json = body == null ? "" : JSON.writeValueAsString(body);
        return send(HttpRequest.newBuilder(URI.create(base + path))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(json)), withCsrf, Map.of());
    }

    public Response request(String method, String path, Map<String, String> headers) {
        return send(HttpRequest.newBuilder(URI.create(base + path)).method(method, HttpRequest.BodyPublishers.noBody()), false, headers);
    }

    public Response login(String email, String password) {
        primeCsrf();
        return post("/api/auth/login", Map.of("email", email, "password", password));
    }

    public String cookie(String name) {
        return cookies.getCookieStore().getCookies().stream()
                .filter(c -> c.getName().equals(name)).map(HttpCookie::getValue).findFirst().orElse(null);
    }

    private Response send(HttpRequest.Builder b, boolean withCsrf, Map<String, String> headers) {
        b.header("Accept", "application/json");
        if (withCsrf) {
            String token = cookie("XSRF-TOKEN");
            if (token != null) b.header("X-XSRF-TOKEN", token);
        }
        headers.forEach(b::header);
        try {
            HttpResponse<String> r = http.send(b.build(), HttpResponse.BodyHandlers.ofString());
            return new Response(r.statusCode(), r.body(), r);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(e);
        }
    }
}
