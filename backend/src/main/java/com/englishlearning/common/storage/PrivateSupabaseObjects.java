package com.englishlearning.common.storage;
import java.net.*;
import java.net.http.*;
import java.nio.ByteBuffer;
import java.time.Duration;
import java.util.concurrent.*;
import tools.jackson.databind.json.JsonMapper;
public abstract class PrivateSupabaseObjects {
    private final String origin,bucket,key; private final JsonMapper json;
    private HttpClient client;
    private synchronized HttpClient client() {
        if (client == null) client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build();
        return client;
    }
    private final int maxBytes;
    protected PrivateSupabaseObjects(String origin, String bucket, String key, JsonMapper json, int maxBytes) {
        this.origin=origin;this.bucket=bucket;this.key=key;this.json=json;this.maxBytes=maxBytes;
    }
    protected abstract String contentType(String extension);
    protected abstract RuntimeException unavailable();
    private void configured() {
        try {
            URI uri=URI.create(origin);
            if(!"https".equals(uri.getScheme()) || uri.getHost()==null || !uri.getHost().matches("[a-z0-9-]+\\.supabase\\.co")
                || uri.getPort()!=-1 || uri.getRawUserInfo()!=null || uri.getRawQuery()!=null || uri.getRawFragment()!=null
                || !uri.getPath().isEmpty() || !bucket.matches("[a-z0-9][a-z0-9-]{2,62}") || key.isBlank()
                || key.contains("\r") || key.contains("\n")) throw new IllegalArgumentException();
        } catch(Exception e) { throw unavailable(); }
    }
    private void privateBucket(long deadline) {
        configured();
        try {
            var row=json.readTree(exchange("GET","/bucket/"+bucket,null,null,65536,deadline));
            if(!row.path("id").asText().equals(bucket) || !row.path("public").isBoolean() || row.path("public").asBoolean()) throw unavailable();
        } catch(Exception e) { throw unavailable(); }
    }
    private String object(String name) {
        if (name == null || !name.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.[a-z]{3,4}")) throw unavailable();
        return contentType(name.substring(name.lastIndexOf('.') + 1));
    }
    public void put(String object,byte[] bytes) {
        String type = object(object);long deadline=deadline();privateBucket(deadline);
        if(bytes.length==0 || bytes.length>maxBytes)throw unavailable();
        exchange("POST","/object/"+bucket+"/"+object,bytes,type,65536,deadline);
        privateBucket(deadline);
    }
    public byte[] read(String object) {
        object(object);long deadline=deadline();privateBucket(deadline);
        return exchange("GET","/object/authenticated/"+bucket+"/"+object,null,null,maxBytes,deadline);
    }
    public void delete(String object) {
        object(object);
        long deadline = deadline();
        privateBucket(deadline);
        exchange("DELETE","/object/"+bucket+"/"+object,null,null,65536,deadline);
    }

    protected Duration operationTimeout() { return Duration.ofSeconds(15); }
    private long deadline() { return System.nanoTime()+operationTimeout().toNanos(); }
    protected CompletableFuture<HttpResponse<byte[]>> send(HttpRequest request, HttpResponse.BodyHandler<byte[]> handler) {
        return client().sendAsync(request,handler);
    }

    // A single deadline covers bucket checks, request-body upload and the complete bounded response.
    private byte[] exchange(String method,String path,byte[] body,String contentType,int limit,long deadline) {
        CompletableFuture<HttpResponse<byte[]>> pending = null;
        try {
            long remaining = deadline-System.nanoTime();
            if (remaining<=0) throw unavailable();
            var builder=HttpRequest.newBuilder(URI.create(origin+"/storage/v1"+path))
                .timeout(Duration.ofNanos(remaining)).header("apikey",key);
            if (!key.startsWith("sb_secret_")) builder.header("Authorization","Bearer "+key);
            if(body!=null) builder.header("Content-Type",contentType).header("x-upsert","false");
            var request=builder.method(method,body==null?HttpRequest.BodyPublishers.noBody():HttpRequest.BodyPublishers.ofByteArray(body)).build();
            pending=send(request,info -> bounded(limit));
            remaining=deadline-System.nanoTime();
            if(remaining<=0) throw new TimeoutException();
            var response=pending.get(remaining,TimeUnit.NANOSECONDS);
            if(response.statusCode()<200||response.statusCode()>=300||response.body().length>limit) throw unavailable();
            return response.body();
        } catch(InterruptedException e) {
            if(pending!=null) pending.cancel(true);
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch(Exception e) {
            if(pending!=null) pending.cancel(true);
            throw unavailable();
        }
    }

    private HttpResponse.BodySubscriber<byte[]> bounded(int limit) {
        return new HttpResponse.BodySubscriber<>() {
            final HttpResponse.BodySubscriber<byte[]> delegate=HttpResponse.BodySubscribers.ofByteArray();
            Flow.Subscription subscription;
            long size;
            boolean failed;
            public CompletionStage<byte[]> getBody(){return delegate.getBody();}
            public void onSubscribe(Flow.Subscription value){subscription=value;delegate.onSubscribe(value);}
            public void onNext(java.util.List<ByteBuffer> buffers){
                if(failed)return;
                for(var buffer:buffers)size+=buffer.remaining();
                if(size>limit){failed=true;subscription.cancel();delegate.onError(unavailable());}
                else delegate.onNext(buffers);
            }
            public void onError(Throwable failure){if(!failed){failed=true;delegate.onError(failure);}}
            public void onComplete(){if(!failed)delegate.onComplete();}
        };
    }
}
