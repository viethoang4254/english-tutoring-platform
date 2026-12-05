package com.englishlearning.features.paymentaccount.storage;

import com.englishlearning.common.storage.PrivateSupabaseObjects;
import com.englishlearning.features.paymentaccount.service.QrImage;
import com.englishlearning.features.paymentaccount.service.ReceivingFailure;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
public class SupabaseQrStorage extends PrivateSupabaseObjects implements PrivateQrStorage {
    public SupabaseQrStorage(@Value("${app.bank-qr.storage-origin:}") String origin,
            @Value("${app.bank-qr.bucket:}") String bucket, @Value("${app.bank-qr.service-key:}") String key, JsonMapper json) {
        super(origin, bucket, key, json, QrImage.MAX);
    }
    @Override protected String contentType(String extension) {
        if (!extension.equals("png")) throw unavailable();
        return "image/png";
    }
    @Override protected ReceivingFailure unavailable() { return new ReceivingFailure(ReceivingFailure.Reason.UNAVAILABLE); }
}
