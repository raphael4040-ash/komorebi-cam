package io.github.raphael4040ash.komorebi;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * こもれび カメラ 안드로이드 앱.
 * 웹앱(GitHub Pages)을 그대로 열고, 웹에서 못 하는 것만 여기서 해요:
 * 폰 카메라로 직접 찍기(NativeCamera), 갤러리에 바로 저장, 볼륨 버튼 셔터, 공유, 카메라 권한, 화면 꺼짐 막기.
 * 웹 쪽을 고치면 앱을 다시 설치하지 않아도 다음에 열 때 바뀐 대로 보여요.
 */
public class MainActivity extends Activity {

    // 앱이 여는 웹 주소. build.gradle에 있어요
    static final String APP_URL = BuildConfig.APP_URL;
    static final String OFFLINE_URL = "file:///android_asset/offline.html";
    static final String ALBUM_DIR = "Komorebi";

    private static final int REQ_CAMERA = 1;
    private static final int REQ_STORAGE = 2;
    private static final int REQ_FILE = 3;
    private static final int REQ_NATIVE_CAMERA = 4;

    private WebView web;
    private NativeCamera cam;
    private boolean pendingFront = false;
    private int camRequest = 0; // 권한 창이 떠 있는 동안 웹이 카메라를 껐는지 알기 위한 번호
    private int pendingRequest = -1;
    private PermissionRequest pendingPermission;
    private ValueCallback<Uri[]> fileCallback;
    private volatile String currentUrl = "";
    private volatile boolean volumeShutter = false;
    private boolean clearHistoryOnLoad = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        // 웹 화면은 투명하게 두고, 그 뒤에 폰 카메라 미리보기를 깔아요 (웹 페이지가 뷰파인더 자리만 비워 둬요)
        web.setBackgroundColor(Color.TRANSPARENT);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#1C1A17"));
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        cam = new NativeCamera(this, root, this::camEvent);
        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setSupportZoom(false);
        s.setUserAgentString(s.getUserAgentString() + " KomorebiApp/" + BuildConfigInfo.version(this));

        web.addJavascriptInterface(new Bridge(), "KomorebiNative");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(APP_URL);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onStart() {
        super.onStart();
        cam.setVisible(true);
    }

    @Override
    protected void onStop() {
        cam.setVisible(false);
        super.onStop();
    }

    // 카메라 소식을 웹에 알려요
    private void camEvent(JSONObject event) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript("window.komorebiCam && window.komorebiCam(" + event + ")", null);
        });
    }

    private void camDenied() {
        try {
            camEvent(new JSONObject().put("type", "error").put("code", "denied").put("wasReady", false));
        } catch (Exception ignored) { }
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        cam.destroy();
        if (web != null) web.destroy();
        web = null;
        super.onDestroy();
    }

    static boolean isAppUrl(String url) {
        return url != null && url.startsWith(APP_URL);
    }

    // ---------- 뒤로 가기: 웹에서 열린 창부터 닫아요 ----------
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    // ---------- 볼륨 버튼 셔터 ----------
    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int k = e.getKeyCode();
        if (volumeShutter && (k == KeyEvent.KEYCODE_VOLUME_DOWN || k == KeyEvent.KEYCODE_VOLUME_UP)) {
            if (e.getAction() == KeyEvent.ACTION_DOWN && e.getRepeatCount() == 0) {
                web.evaluateJavascript("window.komorebiNativeShutter && window.komorebiNativeShutter()", null);
            }
            return true; // 소리 크기는 바꾸지 않아요
        }
        return super.dispatchKeyEvent(e);
    }

    // ---------- 페이지 열기 ----------
    private class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            String url = req.getUrl().toString();
            if (isAppUrl(url) || url.equals(OFFLINE_URL)) return false;
            // 앱 밖 주소는 휴대폰 브라우저로 열어요
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) { }
            return true;
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (clearHistoryOnLoad && isAppUrl(url)) {
                clearHistoryOnLoad = false;
                view.clearHistory(); // 다시 열기 전의 안내 화면으로 뒤로 가지 않게
            }
        }

        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            currentUrl = url == null ? "" : url;
            if (!isAppUrl(currentUrl)) volumeShutter = false;
            // 새 페이지는 카메라를 스스로 다시 켜요
            camRequest++;
            cam.stop();
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
            if (req.isForMainFrame() && isAppUrl(req.getUrl().toString())) {
                view.loadUrl(OFFLINE_URL);
            }
        }
    }

    // ---------- 카메라 권한, 사진 고르기 ----------
    private class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(() -> {
                String origin = request.getOrigin() == null ? "" : request.getOrigin().toString();
                if (!APP_URL.startsWith(origin.endsWith("/") ? origin : origin + "/")) {
                    request.deny();
                    return;
                }
                List<String> want = new ArrayList<>();
                for (String r : request.getResources()) {
                    if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r)) want.add(r);
                }
                if (want.isEmpty()) {
                    request.deny();
                    return;
                }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(want.toArray(new String[0]));
                } else {
                    if (pendingPermission != null) pendingPermission.deny();
                    pendingPermission = request;
                    // 안드로이드 9 이하는 갤러리 저장 권한도 같이 물어봐요 (권한 창은 한 번에 하나만 뜰 수 있어요)
                    if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_CAMERA);
                    } else {
                        requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                    }
                }
            });
        }

        // 웹의 alert, confirm 창을 주소 없이 앱 모양으로 보여요
        @Override
        public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
            if (isFinishing()) return false;
            new AlertDialog.Builder(MainActivity.this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                    .setMessage(message)
                    .setPositiveButton("확인", (d, w) -> result.confirm())
                    .setOnCancelListener(d -> result.confirm())
                    .show();
            return true;
        }

        @Override
        public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
            if (isFinishing()) return false;
            new AlertDialog.Builder(MainActivity.this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                    .setMessage(message)
                    .setPositiveButton("확인", (d, w) -> result.confirm())
                    .setNegativeButton("취소", (d, w) -> result.cancel())
                    .setOnCancelListener(d -> result.cancel())
                    .show();
            return true;
        }

        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (fileCallback != null) fileCallback.onReceiveValue(null);
            fileCallback = callback;
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType("image/*");
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(Intent.createChooser(pick, "사진 고르기"), REQ_FILE);
            } catch (ActivityNotFoundException e) {
                fileCallback = null;
                return false;
            }
            return true;
        }
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code == REQ_NATIVE_CAMERA) {
            if (pendingRequest != camRequest) return; // 그 사이 웹이 카메라를 껐거나 다시 켰어요
            pendingRequest = -1;
            if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) cam.start(pendingFront);
            else camDenied();
            return;
        }
        if (code == REQ_CAMERA && pendingPermission != null) {
            boolean ok = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
            if (ok) pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else pendingPermission.deny();
            pendingPermission = null;
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != REQ_FILE || fileCallback == null) return;
        Uri[] uris = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                int n = data.getClipData().getItemCount();
                uris = new Uri[n];
                for (int i = 0; i < n; i++) uris[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                uris = new Uri[]{data.getData()};
            }
        }
        fileCallback.onReceiveValue(uris);
        fileCallback = null;
    }

    // ---------- 갤러리 저장 ----------
    String saveToGallery(byte[] bytes, String name, long dateMillis) throws Exception {
        String safe = name == null ? "" : name.replaceAll("[^A-Za-z0-9._-]", "_");
        if (!safe.toLowerCase().endsWith(".jpg")) safe = "komorebi_" + System.currentTimeMillis() + ".jpg";
        long taken = dateMillis > 0 ? dateMillis : System.currentTimeMillis();

        if (Build.VERSION.SDK_INT >= 29) {
            ContentResolver cr = getContentResolver();
            ContentValues v = new ContentValues();
            v.put(MediaStore.Images.Media.DISPLAY_NAME, safe);
            v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/" + ALBUM_DIR);
            v.put(MediaStore.Images.Media.DATE_TAKEN, taken);
            v.put(MediaStore.Images.Media.IS_PENDING, 1);
            Uri uri = cr.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (uri == null) throw new Exception("insert failed");
            try (OutputStream out = cr.openOutputStream(uri)) {
                if (out == null) throw new Exception("open failed");
                out.write(bytes);
            } catch (Exception e) {
                cr.delete(uri, null, null);
                throw e;
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Images.Media.IS_PENDING, 0);
            cr.update(uri, done, null, null);
            return uri.toString();
        }

        if (checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
            runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_STORAGE));
            throw new Exception("no storage permission");
        }
        File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), ALBUM_DIR);
        if (!dir.exists() && !dir.mkdirs()) throw new Exception("mkdir failed");
        File f = new File(dir, safe);
        int i = 1;
        while (f.exists()) {
            f = new File(dir, safe.replaceAll("\\.jpg$", "") + "_" + (i++) + ".jpg");
        }
        try (FileOutputStream out = new FileOutputStream(f)) {
            out.write(bytes);
        }
        f.setLastModified(taken);
        MediaScannerConnection.scanFile(this, new String[]{f.getAbsolutePath()}, new String[]{"image/jpeg"}, null);
        return f.getAbsolutePath();
    }

    // ---------- 웹에서 부르는 기능 ----------
    private class Bridge {
        private boolean allowed() {
            return isAppUrl(currentUrl);
        }

        @JavascriptInterface
        public String version() {
            return BuildConfigInfo.version(MainActivity.this);
        }

        /** 사진을 갤러리(사진/Komorebi 앨범)에 저장해요. 성공하면 빈 문자열, 실패하면 이유. */
        @JavascriptInterface
        public String saveImage(String base64, String name, double dateMillis) {
            if (!allowed()) return "not allowed";
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                saveToGallery(bytes, name, (long) dateMillis);
                return "";
            } catch (Exception e) {
                return String.valueOf(e.getMessage());
            }
        }

        /** 다른 앱으로 사진 보내기 */
        @JavascriptInterface
        public boolean share(String base64, String name) {
            if (!allowed()) return false;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                File[] old = dir.listFiles();
                if (old != null) for (File o : old) o.delete();
                String safe = name == null ? "komorebi.jpg" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                if (!safe.toLowerCase().endsWith(".jpg")) safe = "komorebi.jpg";
                File f = new File(dir, safe);
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(bytes);
                }
                final Uri uri = ShareProvider.uriFor(f);
                runOnUiThread(() -> {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("image/jpeg");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    try {
                        startActivity(Intent.createChooser(send, "사진 보내기"));
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "보낼 앱이 없어요", Toast.LENGTH_SHORT).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        // ---------- 여러 장 한꺼번에 보내기: shareBegin → shareAdd(여러 번) → shareSend ----------
        private final ArrayList<File> pendingShare = new ArrayList<>();

        @JavascriptInterface
        public synchronized boolean shareBegin() {
            if (!allowed()) return false;
            pendingShare.clear();
            File dir = new File(getCacheDir(), "share");
            if (!dir.exists()) dir.mkdirs();
            File[] old = dir.listFiles();
            if (old != null) for (File o : old) o.delete();
            return true;
        }

        @JavascriptInterface
        public synchronized boolean shareAdd(String base64, String name) {
            if (!allowed() || pendingShare.size() >= 100) return false;
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "share");
                if (!dir.exists()) dir.mkdirs();
                String safe = name == null ? "komorebi.jpg" : name.replaceAll("[^A-Za-z0-9._-]", "_");
                if (!safe.toLowerCase().endsWith(".jpg") || safe.startsWith(".")) safe = "komorebi.jpg";
                File f = new File(dir, safe);
                int i = 2;
                while (f.exists()) {
                    f = new File(dir, safe.replaceAll("(?i)\\.jpg$", "") + "_" + (i++) + ".jpg");
                }
                try (FileOutputStream out = new FileOutputStream(f)) {
                    out.write(bytes);
                }
                pendingShare.add(f);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public synchronized boolean shareSend() {
            if (!allowed() || pendingShare.isEmpty()) return false;
            final ArrayList<Uri> uris = new ArrayList<>();
            for (File f : pendingShare) uris.add(ShareProvider.uriFor(f));
            pendingShare.clear();
            runOnUiThread(() -> {
                Intent send;
                if (uris.size() == 1) {
                    send = new Intent(Intent.ACTION_SEND);
                    send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    send = new Intent(Intent.ACTION_SEND_MULTIPLE);
                    send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                send.setType("image/jpeg");
                // 받는 앱이 사진을 읽을 수 있게 모든 사진에 읽기 허락을 붙여요
                ClipData clip = ClipData.newRawUri("", uris.get(0));
                for (int k = 1; k < uris.size(); k++) clip.addItem(new ClipData.Item(uris.get(k)));
                send.setClipData(clip);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivity(Intent.createChooser(send, uris.size() + "장 보내기"));
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "보낼 앱이 없어요", Toast.LENGTH_SHORT).show();
                }
            });
            return true;
        }

        /** 카메라 화면이 보일 때만 볼륨 버튼을 셔터로 써요 */
        @JavascriptInterface
        public void setVolumeShutter(boolean on) {
            volumeShutter = on && allowed();
        }

        // ---------- 폰 카메라로 직접 찍기. 결과는 window.komorebiCam(소식)으로 알려요 ----------

        @JavascriptInterface
        public void camStart(String facing) {
            final boolean front = "user".equals(facing);
            runOnUiThread(() -> {
                if (!allowed()) return;
                camRequest++;
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    cam.start(front);
                    return;
                }
                pendingFront = front;
                pendingRequest = camRequest;
                // 안드로이드 9 이하는 갤러리 저장 권한도 같이 물어봐요
                if (Build.VERSION.SDK_INT < 29 && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.CAMERA, Manifest.permission.WRITE_EXTERNAL_STORAGE}, REQ_NATIVE_CAMERA);
                } else {
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_NATIVE_CAMERA);
                }
            });
        }

        @JavascriptInterface
        public void camStop() {
            runOnUiThread(() -> {
                camRequest++;
                cam.stop();
            });
        }

        /** 뷰파인더 자리 (CSS 픽셀). pageWidth로 화면 픽셀 배율을 구해요 */
        @JavascriptInterface
        public void camLayout(double x, double y, double w, double h, double pageWidth) {
            runOnUiThread(() -> {
                if (!allowed() || pageWidth <= 0 || web == null) return;
                double k = web.getWidth() / pageWidth;
                int l = (int) Math.floor(x * k), t = (int) Math.floor(y * k);
                cam.layout(l, t, (int) Math.ceil((x + w) * k) - l, (int) Math.ceil((y + h) * k) - t);
            });
        }

        /** 미리보기 색감: 숫자 20개를 쉼표로. 빈 문자열이면 원래 색 */
        @JavascriptInterface
        public void camFilter(String csv) {
            float[] m = null;
            try {
                String[] a = csv == null ? new String[0] : csv.split(",");
                if (a.length == 20) {
                    m = new float[20];
                    for (int i = 0; i < 20; i++) m[i] = Float.parseFloat(a[i].trim());
                }
            } catch (NumberFormatException e) {
                m = null;
            }
            final float[] v = m;
            runOnUiThread(() -> { if (allowed()) cam.filter(v); });
        }

        @JavascriptInterface
        public void camZoom(double ratio) {
            runOnUiThread(() -> { if (allowed()) cam.zoom((float) ratio); });
        }

        @JavascriptInterface
        public void camExposure(double ev) {
            runOnUiThread(() -> { if (allowed()) cam.exposure(ev); });
        }

        @JavascriptInterface
        public void camFocus(double x, double y) {
            runOnUiThread(() -> { if (allowed()) cam.focus((float) x, (float) y); });
        }

        @JavascriptInterface
        public void camShoot(boolean flash) {
            runOnUiThread(() -> { if (allowed()) cam.shoot(flash); });
        }

        /** 찍은 사진 파일을 base64로 건네고 지워요. 없으면 빈 문자열 */
        @JavascriptInterface
        public String camPhoto(String id) {
            if (!allowed()) return "";
            File f = cam.shotFile(id);
            if (f == null || !f.exists()) return "";
            try (FileInputStream in = new FileInputStream(f)) {
                ByteArrayOutputStream out = new ByteArrayOutputStream((int) f.length());
                byte[] buf = new byte[64 * 1024];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            } finally {
                f.delete();
            }
        }

        /** 인터넷 없이 처음 열었을 때 다시 시도 */
        @JavascriptInterface
        public void retry() {
            runOnUiThread(() -> {
                clearHistoryOnLoad = true;
                web.loadUrl(APP_URL);
            });
        }
    }
}
