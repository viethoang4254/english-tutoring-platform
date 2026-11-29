package com.englishlearning.features.assignment.service;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

public final class GoogleDriveLink {
    private static final String ID = "[A-Za-z0-9_-]+";
    private static final String ACCOUNT = "(?:u/[0-9]+/)?";
    private static final Pattern FILE = Pattern.compile("/file/" + ACCOUNT + "d/" + ID + "(?:/(?:view|edit|preview))?/?");
    private static final Pattern FOLDER = Pattern.compile("/drive/" + ACCOUNT + "folders/" + ID + "/?");
    private static final Pattern DOC = Pattern.compile("/(?:document|spreadsheets|presentation)/" + ACCOUNT
            + "d/" + ID + "(?:/(?:edit|view|preview|present))?/?");
    private static final Pattern FRAGMENT = Pattern.compile("(?:gid|tab|heading|slide)=[A-Za-z0-9_.-]+");
    private static final Pattern SHARE_PARAMETER = Pattern.compile(
            "usp=(?:sharing|drive_link|drivesdk)|resourcekey=" + ID
            + "|(?:gid|ouid)=[0-9]+|tab=[A-Za-z0-9_.-]+|(?:sd|rtpof)=(?:true|false)");

    private GoogleDriveLink() {}

    /** Legacy text stays readable. Only recognized sharing links become navigation targets. */
    public static String sharingUrl(String value) {
        if (value == null || value.length() > 2048) return null;
        URI uri;
        try {
            uri = new URI(value);
        } catch (URISyntaxException invalid) {
            return null;
        }
        if (!"https".equalsIgnoreCase(uri.getScheme())) return null;
        boolean drive = "drive.google.com".equalsIgnoreCase(uri.getRawAuthority());
        boolean docs = "docs.google.com".equalsIgnoreCase(uri.getRawAuthority());
        if (!drive && !docs) return null;
        String path = uri.getRawPath();
        boolean openById = drive && "/open".equals(path);
        if (drive && !openById && !FILE.matcher(path).matches() && !FOLDER.matcher(path).matches()) return null;
        if (docs && !DOC.matcher(path).matches()) return null;
        String fragment = uri.getRawFragment();
        if (fragment != null && !(docs && FRAGMENT.matcher(fragment).matches())) return null;

        Set<String> keys = new HashSet<>();
        if (uri.getRawQuery() != null) {
            for (String pair : uri.getRawQuery().split("&", -1)) {
                if (!(openById && pair.matches("id=" + ID)) && !SHARE_PARAMETER.matcher(pair).matches()) return null;
                if (!keys.add(pair.substring(0, pair.indexOf('=')))) return null;
            }
        }
        return openById && !keys.contains("id") ? null : value;
    }
}
