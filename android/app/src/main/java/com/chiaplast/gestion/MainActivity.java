package com.chiaplast.gestion;

import android.annotation.SuppressLint;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

public class MainActivity extends AppCompatActivity {
    private static final String HOST_APP = "appassets.androidplatform.net";
    private static final String ORIGEN_APP = "https://" + HOST_APP;

    private WebView webView;
    private PuenteDescargas puenteDescargas;
    private ActivityResultLauncher<Intent> elegirArchivos;
    private ValueCallback<Uri[]> archivosPedidos;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        elegirArchivos = registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(), this::entregarArchivosElegidos);
        puenteDescargas = new PuenteDescargas(this);

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(false);

        WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public android.webkit.WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                return assetLoader.shouldInterceptRequest(request.getUrl());
            }

            // La ventana solo muestra la app: cualquier otro sitio se abre en el navegador, y solo si alguien lo tocó.
            @Override
            public boolean shouldOverrideUrlLoading(@NonNull WebView view, @NonNull WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (esDeLaApp(uri)) return false;
                if (request.isForMainFrame() && request.hasGesture()) {
                    PuenteDescargas.abrirFuera(MainActivity.this, uri);
                }
                return true;
            }
        });

        // Con un WebChromeClient puesto, el WebView ya muestra solo las ventanas de alert(), confirm() y prompt();
        // sin él, confirm() contesta "no" sin preguntar.
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                pedirArchivos(callback, params.getAcceptTypes(),
                        params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                return true;
            }
        });

        puenteDescargas.conectar(webView, ORIGEN_APP);

        setContentView(webView);
        if (savedInstanceState == null) {
            webView.loadUrl(ORIGEN_APP + "/assets/public/index.html");
        } else {
            webView.restoreState(savedInstanceState);
        }
    }

    private static boolean esDeLaApp(Uri uri) {
        String ruta = uri.getPath();
        return "https".equals(uri.getScheme()) && HOST_APP.equals(uri.getHost())
                && ruta != null && ruta.startsWith("/assets/");
    }

    /** <input type="file">: abre el selector del sistema. El WebView espera siempre una respuesta, aunque sea null. */
    private void pedirArchivos(ValueCallback<Uri[]> callback, String[] tipos, boolean varios) {
        if (archivosPedidos != null) archivosPedidos.onReceiveValue(null);
        archivosPedidos = callback;
        boolean imagenes = tipos != null && tipos.length > 0 && tipos[0] != null && tipos[0].startsWith("image/");
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        // Los respaldos .json llegan con tipos distintos según la app que los guardó: se muestran todos y la página revisa.
        intent.setType(imagenes ? "image/*" : "*/*");
        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, varios);
        // Abre donde la app guarda los respaldos. En "Recientes" Android no enseña los .json.
        if (!imagenes && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent.putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(
                    "com.android.externalstorage.documents", "primary:Download/Chiaplast"));
        }
        try {
            elegirArchivos.launch(intent);
        } catch (ActivityNotFoundException e) {
            archivosPedidos = null;
            callback.onReceiveValue(null);
        }
    }

    private void entregarArchivosElegidos(ActivityResult resultado) {
        ValueCallback<Uri[]> callback = archivosPedidos;
        archivosPedidos = null;
        if (callback == null) return;
        Uri[] elegidos = null;
        Intent datos = resultado.getData();
        if (resultado.getResultCode() == RESULT_OK && datos != null) {
            ClipData varios = datos.getClipData();
            if (varios != null && varios.getItemCount() > 0) {
                elegidos = new Uri[varios.getItemCount()];
                for (int i = 0; i < elegidos.length; i++) elegidos[i] = varios.getItemAt(i).getUri();
            } else if (datos.getData() != null) {
                elegidos = new Uri[]{datos.getData()};
            }
        }
        callback.onReceiveValue(elegidos);
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        if (webView != null) webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        if (puenteDescargas != null) puenteDescargas.cerrar();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }
}
