package com.reelsscheduler.media;

import java.io.IOException;
import java.io.InputStream;

/**
 * Where uploaded files live. {@link LocalMediaStorage} keeps them on disk; an S3/R2
 * implementation can replace it without touching the rest of the app.
 */
public interface MediaStorage {

    void put(String key, InputStream content, long size, String contentType) throws IOException;

    InputStream get(String key) throws IOException;

    void delete(String key) throws IOException;
}
