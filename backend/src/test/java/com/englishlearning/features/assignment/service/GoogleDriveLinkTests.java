package com.englishlearning.features.assignment.service;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import static org.junit.jupiter.api.Assertions.*;

class GoogleDriveLinkTests {
    @ParameterizedTest
    @ValueSource(strings={
            "https://drive.google.com/file/d/audio_01-Ab/view?usp=sharing&resourcekey=0-key123",
            "https://drive.google.com/drive/folders/videos123",
            "https://drive.google.com/drive/u/1/folders/videos123?usp=drive_link",
            "https://drive.google.com/open?id=recording_1",
            "https://docs.google.com/document/d/Doc123/edit?tab=t.0#heading=h.intro",
            "https://docs.google.com/spreadsheets/d/Sheet123/edit#gid=12",
            "https://docs.google.com/presentation/d/Slides123/present?usp=sharing#slide=id.slide1"
    })
    void acceptsSharingLinksWithoutDiscardingResourceKeys(String url) {
        assertEquals(url,GoogleDriveLink.sharingUrl(url));
    }

    @ParameterizedTest
    @ValueSource(strings={
            "An earlier written answer", "http://drive.google.com/file/d/voice/view",
            "https://drive.google.com.example.invalid/file/d/voice/view", "https://drive.google.com@other.invalid/file/d/voice/view",
            "https://user@drive.google.com/file/d/voice/view", "https://drive.google.com:9999/file/d/voice/view",
            "https://drive.google.com/open", "https://drive.google.com/open?id=one&id=two",
            "https://drive.google.com/file/d/voice/view?continue=https://example.invalid",
            "https://docs.google.com/document/d/doc/edit?access_token=secret",
            "https://docs.google.com/document/d/doc/edit#https://example.invalid",
            "https://drive.google.com/file/d/%2e%2e/view", "https://drive.google.com/file/d/voice/../../other",
            "https://drive.google.com/drive/my-drive", "javascript:alert(1)"
    })
    void otherValuesNeverBecomeNavigationTargets(String value) {
        assertNull(GoogleDriveLink.sharingUrl(value));
    }
}
