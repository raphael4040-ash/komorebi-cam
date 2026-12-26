package io.github.raphael4040ash.komorebi;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ColorMatrix;
import android.graphics.ColorMatrixColorFilter;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.util.Range;
import android.view.Surface;
import android.view.View;
import android.widget.FrameLayout;

import androidx.annotation.NonNull;
import androidx.camera.core.AspectRatio;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.CameraState;
import androidx.camera.core.ExposureState;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.LifecycleRegistry;

import com.google.common.util.concurrent.ListenableFuture;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * 폰 카메라를 직접 쓰는 부분이에요.
 * 미리보기는 웹 화면 뒤에 깔고(웹의 뷰파인더 자리는 투명하게 비워 둬요), 사진은 카메라의 사진 모드로 찍어요.
 * 필름 효과는 지금처럼 웹에서 입혀요. 모든 메서드는 메인 스레드에서 불러야 해요.
 */
final class NativeCamera implements LifecycleOwner {

    interface Events {
        void emit(JSONObject event);
    }

    private final Activity activity;
    private final FrameLayout root;
    private PreviewView view;
    private float[] colors = null;
    private final Events events;
    private final LifecycleRegistry lifecycle = new LifecycleRegistry(this);
    private final ExecutorService io = Executors.newSingleThreadExecutor();

    private boolean wanted = false;     // 웹이 카메라를 켜 달라고 한 상태
    private boolean visible = false;    // 앱 화면이 보이는 상태
    private boolean ready = false;
    private int session = 0;            // 켜고 끌 때마다 올라가서, 늦게 도착한 옛날 결과를 버려요
    private boolean front = false;
    private ProcessCameraProvider provider;
    private Camera camera;
    private ImageCapture capture;
    private int shotNo = 0;

    NativeCamera(Activity activity, FrameLayout root, Events events) {
        this.activity = activity;
        this.root = root;
        this.events = events;
        newView();
        lifecycle.setCurrentState(Lifecycle.State.CREATED);
        File[] old = shotDir().listFiles();
        if (old != null) for (File f : old) f.delete();
    }

    /**
     * 켤 때마다 미리보기를 새로 만들어요. 쓰던 것을 다시 쓰면 지난번의 "화면이 나오는 중" 상태가 남아 있어서,
     * 아직 까만 화면인데 켜졌다고 알리게 돼요.
     */
    private void newView() {
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(1, 1);
        if (view != null) {
            p = (FrameLayout.LayoutParams) view.getLayoutParams();
            view.getPreviewStreamState().removeObservers(this);
            root.removeView(view);
        }
        view = new PreviewView(activity);
        // 웹 화면 뒤에 깔고 색감 필터를 입히려면 TextureView 방식이어야 해요
        view.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        view.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        view.setVisibility(View.INVISIBLE);
        root.addView(view, 0, p);
        applyColors();
    }

    @NonNull
    @Override
    public Lifecycle getLifecycle() {
        return lifecycle;
    }

    // ---------- 켜고 끄기 ----------

    void start(boolean useFront) {
        stop();
        newView();
        wanted = true;
        front = useFront;
        final int mine = ++session;
        send("opening", null);
        final ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(activity);
        f.addListener(() -> {
            if (mine != session) return;
            try {
                provider = f.get();
                bind(mine);
            } catch (Exception e) {
                fail("bind", e);
            }
        }, ContextCompat.getMainExecutor(activity));
    }

    void stop() {
        session++;
        wanted = false;
        ready = false;
        camera = null;
        capture = null;
        if (provider != null) provider.unbindAll();
        view.setVisibility(View.INVISIBLE);
        syncLifecycle();
    }

    void setVisible(boolean on) {
        visible = on;
        syncLifecycle();
    }

    void destroy() {
        session++;
        if (provider != null) provider.unbindAll();
        lifecycle.setCurrentState(Lifecycle.State.DESTROYED);
        io.shutdown();
    }

    private void syncLifecycle() {
        if (lifecycle.getCurrentState() == Lifecycle.State.DESTROYED) return;
        lifecycle.setCurrentState(wanted && visible ? Lifecycle.State.RESUMED : Lifecycle.State.CREATED);
    }

    private void bind(final int mine) throws Exception {
        CameraSelector sel = front ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
        if (!provider.hasCamera(sel)) {
            front = !front;
            sel = front ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
            if (!provider.hasCamera(sel)) {
                fail("none", null);
                return;
            }
        }
        AspectRatioStrategy ratio = new AspectRatioStrategy(AspectRatio.RATIO_4_3, AspectRatioStrategy.FALLBACK_RULE_AUTO);
        Preview preview = new Preview.Builder()
                .setTargetRotation(Surface.ROTATION_0)
                .setResolutionSelector(new ResolutionSelector.Builder().setAspectRatioStrategy(ratio).build())
                .build();
        // 사진은 센서가 낼 수 있는 가장 큰 4:3 크기로, 속도보다 화질을 먼저
        capture = new ImageCapture.Builder()
                .setCaptureMode(ImageCapture.CAPTURE_MODE_MAXIMIZE_QUALITY)
                .setJpegQuality(97)
                .setTargetRotation(Surface.ROTATION_0)
                .setFlashMode(ImageCapture.FLASH_MODE_OFF)
                .setResolutionSelector(new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(ratio)
                        .setResolutionStrategy(ResolutionStrategy.HIGHEST_AVAILABLE_STRATEGY)
                        .build())
                .build();
        syncLifecycle();
        provider.unbindAll();
        view.setVisibility(View.VISIBLE);
        preview.setSurfaceProvider(view.getSurfaceProvider());
        camera = provider.bindToLifecycle(this, sel, preview, capture);

        view.getPreviewStreamState().observe(this, s -> {
            if (mine != session || ready || s != PreviewView.StreamState.STREAMING) return;
            ready = true;
            sendReady();
        });
        camera.getCameraInfo().getCameraState().observe(this, s -> {
            if (mine != session || s.getError() == null) return;
            switch (s.getError().getCode()) {
                case CameraState.ERROR_CAMERA_IN_USE:
                case CameraState.ERROR_MAX_CAMERAS_IN_USE:
                    fail("busy", null);
                    break;
                case CameraState.ERROR_CAMERA_DISABLED:
                case CameraState.ERROR_CAMERA_FATAL_ERROR:
                case CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED:
                case CameraState.ERROR_STREAM_CONFIG:
                    fail("device", null);
                    break;
                default:
                    break; // 잠깐 끊긴 것은 CameraX가 알아서 다시 켜요
            }
        });
    }

    private void sendReady() {
        try {
            JSONObject o = new JSONObject();
            o.put("facing", front ? "user" : "environment");
            ZoomState z = camera.getCameraInfo().getZoomState().getValue();
            o.put("zoomMin", z == null ? 1 : z.getMinZoomRatio());
            o.put("zoomMax", z == null ? 1 : z.getMaxZoomRatio());
            ExposureState ex = camera.getCameraInfo().getExposureState();
            Range<Integer> r = ex.getExposureCompensationRange();
            double step = ex.isExposureCompensationSupported() ? ex.getExposureCompensationStep().doubleValue() : 0;
            o.put("evStep", step);
            o.put("evMin", r.getLower() * step);
            o.put("evMax", r.getUpper() * step);
            o.put("flash", camera.getCameraInfo().hasFlashUnit());
            if (capture != null && capture.getResolutionInfo() != null) {
                o.put("photoW", capture.getResolutionInfo().getResolution().getWidth());
                o.put("photoH", capture.getResolutionInfo().getResolution().getHeight());
            }
            send("ready", o);
        } catch (Exception e) {
            fail("bind", e);
        }
    }

    private void fail(String code, Exception e) {
        boolean wasReady = ready;
        stop();
        try {
            JSONObject o = new JSONObject();
            o.put("code", code);
            o.put("wasReady", wasReady);
            o.put("detail", e == null ? "" : String.valueOf(e));
            send("error", o);
        } catch (Exception ignored) { }
    }

    private void send(String type, JSONObject o) {
        try {
            if (o == null) o = new JSONObject();
            o.put("type", type);
            events.emit(o);
        } catch (Exception ignored) { }
    }

    // ---------- 화면 자리와 색감 ----------

    /** 웹 뷰파인더 자리(픽셀)에 미리보기를 맞춰요 */
    void layout(int x, int y, int w, int h) {
        FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) view.getLayoutParams();
        if (p.leftMargin == x && p.topMargin == y && p.width == w && p.height == h) return;
        p.leftMargin = x;
        p.topMargin = y;
        p.width = Math.max(1, w);
        p.height = Math.max(1, h);
        view.setLayoutParams(p);
    }

    /** 미리보기 색감: 4x5 색 행렬 (쉼표로 구분한 숫자 20개). 저장되는 사진에는 영향이 없어요 */
    void filter(float[] m) {
        colors = m != null && m.length == 20 ? m : null;
        applyColors();
    }

    private void applyColors() {
        if (colors == null) {
            view.setLayerType(View.LAYER_TYPE_NONE, null);
            return;
        }
        Paint paint = new Paint();
        paint.setColorFilter(new ColorMatrixColorFilter(new ColorMatrix(colors)));
        view.setLayerType(View.LAYER_TYPE_HARDWARE, paint);
    }

    // ---------- 줌, 밝기, 초점 ----------

    void zoom(float ratio) {
        if (camera != null) camera.getCameraControl().setZoomRatio(ratio);
    }

    void exposure(double ev) {
        if (camera == null) return;
        ExposureState ex = camera.getCameraInfo().getExposureState();
        if (!ex.isExposureCompensationSupported()) return;
        double step = ex.getExposureCompensationStep().doubleValue();
        int idx = step > 0 ? (int) Math.round(ev / step) : 0;
        camera.getCameraControl().setExposureCompensationIndex(ex.getExposureCompensationRange().clamp(idx));
    }

    /** x, y: 미리보기 안에서의 위치 (0~1) */
    void focus(float x, float y) {
        if (camera == null) return;
        MeteringPoint p = view.getMeteringPointFactory().createPoint(x * view.getWidth(), y * view.getHeight());
        camera.getCameraControl().startFocusAndMetering(
                new FocusMeteringAction.Builder(p).setAutoCancelDuration(5, TimeUnit.SECONDS).build());
    }

    // ---------- 찍기 ----------

    private File shotDir() {
        File d = new File(activity.getCacheDir(), "shots");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    File shotFile(String id) {
        if (id == null || !id.matches("[0-9]{1,18}")) return null;
        return new File(shotDir(), id + ".jpg");
    }

    void shoot(boolean flash) {
        final int mine = session;
        if (capture == null || !ready) {
            shotError("not ready");
            return;
        }
        final String id = String.valueOf(System.currentTimeMillis() * 100 + (shotNo++ % 100));
        final File f = shotFile(id);
        final long t0 = System.currentTimeMillis();
        capture.setFlashMode(flash ? ImageCapture.FLASH_MODE_ON : ImageCapture.FLASH_MODE_OFF);
        capture.takePicture(new ImageCapture.OutputFileOptions.Builder(f).build(), io, new ImageCapture.OnImageSavedCallback() {
            @Override
            public void onImageSaved(@NonNull ImageCapture.OutputFileResults r) {
                shotDone(id, f, "native", t0);
            }

            @Override
            public void onError(@NonNull ImageCaptureException e) {
                // 사진 모드가 실패하면 화면에 보이던 장면이라도 남겨요
                activity.runOnUiThread(() -> {
                    Bitmap b = mine == session ? view.getBitmap() : null;
                    if (b == null) {
                        shotError(String.valueOf(e.getMessage()));
                        return;
                    }
                    final boolean mirrored = front;
                    try {
                        io.execute(() -> saveScreen(id, f, b, mirrored, t0));
                    } catch (RuntimeException closed) {
                        shotError("closed");
                    }
                });
            }
        });
    }

    private void saveScreen(String id, File f, Bitmap b, boolean mirrored, long t0) {
        try (FileOutputStream out = new FileOutputStream(f)) {
            Bitmap s = b;
            if (mirrored) { // 앞 카메라 미리보기는 거울처럼 보여서, 사진과 같은 방향으로 되돌려요
                Matrix m = new Matrix();
                m.setScale(-1, 1);
                s = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            }
            s.compress(Bitmap.CompressFormat.JPEG, 96, out);
        } catch (Exception e) {
            shotError(String.valueOf(e.getMessage()));
            return;
        }
        shotDone(id, f, "screen", t0);
    }

    private void shotDone(String id, File f, String via, long t0) {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(f.getAbsolutePath(), o);
        if (o.outWidth <= 0 || f.length() == 0) {
            shotError("empty photo");
            return;
        }
        try {
            JSONObject r = new JSONObject();
            r.put("id", id);
            r.put("via", via);
            r.put("w", o.outWidth);
            r.put("h", o.outHeight);
            r.put("bytes", f.length());
            r.put("ms", System.currentTimeMillis() - t0);
            send("photo", r);
        } catch (Exception e) {
            shotError("json");
        }
    }

    private void shotError(String why) {
        try {
            JSONObject o = new JSONObject();
            o.put("detail", why);
            send("photoError", o);
        } catch (Exception ignored) { }
    }
}
