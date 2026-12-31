package com.chiaplast.gestion;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebView;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;
import androidx.appcompat.app.AppCompatActivity;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Guarda en el teléfono los archivos que genera la página (respaldo, CSV, PDF).
 *
 * La página ve un objeto "ChiaplastAndroid" con postMessage(); el sistema solo lo entrega a la página de la app
 * (ORIGEN), nunca a otro sitio ni a marcos de otro sitio. Los archivos llegan en partes de unos 384 KB en base64,
 * se juntan en un temporal y al terminar pasan a Descargas/Chiaplast. Ver src/core/descargas.js.
 */
final class PuenteDescargas implements WebViewCompat.WebMessageListener {
    private static final String ETIQUETA = "ChiaplastDescargas";
    private static final String CARPETA = "Chiaplast";

    private final AppCompatActivity actividad;
    private final ExecutorService fondo = Executors.newSingleThreadExecutor();
    private final ActivityResultLauncher<Intent> elegirDestino;

    // Archivo que se está recibiendo. Solo se toca en el hilo principal.
    private String id;
    private String nombre;
    private String tipo;
    private long esperados;
    private long recibidos;
    private File temporal;
    private OutputStream salida;

    // Archivo completo esperando que la persona elija dónde guardarlo (Android 7 a 9).
    private File porEntregar;
    private int turnoPorEntregar;
    private JavaScriptReplyProxy respuestaPorEntregar;

    /** Se crea en onCreate, antes de que la actividad empiece: lo pide registerForActivityResult. */
    PuenteDescargas(@NonNull AppCompatActivity actividad) {
        this.actividad = actividad;
        this.elegirDestino = actividad.registerForActivityResult(
                new ActivityResultContracts.StartActivityForResult(), this::alElegirDestino);
    }

    /** Conecta el puente. Debe llamarse antes de cargar la página. */
    void conectar(@NonNull WebView webView, @NonNull String origen) {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(webView, "ChiaplastAndroid", Collections.singleton(origen), this);
        } else {
            Log.w(ETIQUETA, "WebView muy antiguo: no se podrán guardar archivos");
        }
    }

    void cerrar() {
        descartar();
        fondo.shutdown();
    }

    @Override
    public void onPostMessage(@NonNull WebView view, @NonNull WebMessageCompat message, @NonNull Uri sourceOrigin,
                              boolean isMainFrame, @NonNull JavaScriptReplyProxy replyProxy) {
        if (!isMainFrame) return;
        int turno = 0;
        try {
            String texto = message.getData();
            if (texto == null) return;
            JSONObject pedido = new JSONObject(texto);
            turno = pedido.optInt("turno");
            atender(pedido, turno, replyProxy);
        } catch (JSONException | IOException | RuntimeException e) {
            Log.e(ETIQUETA, "No se pudo atender el pedido", e);
            descartar();
            responder(replyProxy, turno, false, "No se pudo guardar", null);
        }
    }

    private void atender(JSONObject pedido, int turno, JavaScriptReplyProxy respuesta) throws JSONException, IOException {
        String op = pedido.getString("op");
        if ("abrir".equals(op)) {
            boolean abierto = abrirFuera(actividad, Uri.parse(pedido.getString("url")));
            responder(respuesta, turno, abierto, abierto ? null : "No hay navegador para abrir el enlace", null);
            return;
        }
        String idPedido = pedido.getString("id");
        if ("iniciar".equals(op)) {
            descartar();
            id = idPedido;
            nombre = limpiarNombre(pedido.optString("nombre"));
            tipo = limpiarTipo(pedido.optString("tipo"));
            esperados = pedido.getLong("bytes");
            recibidos = 0;
            temporal = File.createTempFile("descarga", ".tmp", actividad.getCacheDir());
            salida = new FileOutputStream(temporal);
            responder(respuesta, turno, true, null, null);
            return;
        }
        if (!idPedido.equals(id)) {
            responder(respuesta, turno, false, "El archivo ya no se estaba guardando", null);
            return;
        }
        if ("parte".equals(op)) {
            byte[] datos = Base64.decode(pedido.getString("datos"), Base64.DEFAULT);
            salida.write(datos);
            recibidos += datos.length;
            responder(respuesta, turno, true, null, null);
        } else if ("terminar".equals(op)) {
            terminar(turno, respuesta);
        } else {
            descartar();
            responder(respuesta, turno, true, null, null);
        }
    }

    private void terminar(int turno, JavaScriptReplyProxy respuesta) throws IOException {
        salida.close();
        salida = null;
        if (recibidos != esperados) throw new IOException("Llegaron " + recibidos + " de " + esperados + " bytes");
        File archivo = temporal;
        String nombreFinal = nombre;
        String tipoFinal = tipo;
        temporal = null;
        id = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            fondo.execute(() -> {
                boolean listo = false;
                try {
                    guardarEnDescargas(archivo, nombreFinal, tipoFinal);
                    listo = true;
                } catch (IOException | RuntimeException e) {
                    Log.e(ETIQUETA, "No se pudo guardar en Descargas", e);
                } finally {
                    borrar(archivo);
                }
                responderDesdeFondo(respuesta, turno, listo, "No se pudo guardar en Descargas",
                        "guardado en Descargas/" + CARPETA);
            });
            return;
        }
        // Android 7 a 9: escribir directo en Descargas pediría un permiso peligroso; la persona elige el lugar.
        if (porEntregar != null) borrar(porEntregar);
        porEntregar = archivo;
        turnoPorEntregar = turno;
        respuestaPorEntregar = respuesta;
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(tipoFinal);
        intent.putExtra(Intent.EXTRA_TITLE, nombreFinal);
        try {
            elegirDestino.launch(intent);
        } catch (ActivityNotFoundException e) {
            borrar(archivo);
            porEntregar = null;
            respuestaPorEntregar = null;
            responder(respuesta, turno, false, "El teléfono no tiene dónde guardar archivos", null);
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private void guardarEnDescargas(File archivo, String nombreFinal, String tipoFinal) throws IOException {
        ContentResolver resolver = actividad.getContentResolver();
        ContentValues datos = new ContentValues();
        datos.put(MediaStore.MediaColumns.DISPLAY_NAME, nombreFinal);
        datos.put(MediaStore.MediaColumns.MIME_TYPE, tipoFinal);
        datos.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + CARPETA);
        datos.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri destino = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, datos);
        if (destino == null) throw new IOException("Descargas no aceptó el archivo");
        try {
            copiar(resolver, archivo, destino);
            ContentValues listo = new ContentValues();
            listo.put(MediaStore.MediaColumns.IS_PENDING, 0);
            resolver.update(destino, listo, null, null);
        } catch (IOException | RuntimeException e) {
            resolver.delete(destino, null, null); // sin archivos a medias en Descargas
            throw e;
        }
    }

    private void alElegirDestino(ActivityResult resultado) {
        File archivo = porEntregar;
        JavaScriptReplyProxy respuesta = respuestaPorEntregar;
        int turno = turnoPorEntregar;
        porEntregar = null;
        respuestaPorEntregar = null;
        if (archivo == null || respuesta == null) return;
        Intent datos = resultado.getData();
        Uri destino = datos == null ? null : datos.getData();
        if (resultado.getResultCode() != AppCompatActivity.RESULT_OK || destino == null) {
            borrar(archivo);
            responder(respuesta, turno, false, "No se eligió dónde guardarlo", null);
            return;
        }
        ContentResolver resolver = actividad.getContentResolver();
        fondo.execute(() -> {
            boolean listo = false;
            try {
                copiar(resolver, archivo, destino);
                listo = true;
            } catch (IOException | RuntimeException e) {
                Log.e(ETIQUETA, "No se pudo guardar en el lugar elegido", e);
            } finally {
                borrar(archivo);
            }
            responderDesdeFondo(respuesta, turno, listo, "No se pudo guardar en ese lugar", "guardado");
        });
    }

    private static void copiar(ContentResolver resolver, File origen, Uri destino) throws IOException {
        try (InputStream entrada = new FileInputStream(origen);
             OutputStream hacia = resolver.openOutputStream(destino)) {
            if (hacia == null) throw new IOException("No se pudo abrir el destino");
            byte[] bloque = new byte[64 * 1024];
            int n;
            while ((n = entrada.read(bloque)) > 0) hacia.write(bloque, 0, n);
            hacia.flush();
        }
    }

    /** Suelta el archivo a medio recibir, si había uno. */
    private void descartar() {
        id = null;
        if (salida != null) {
            try {
                salida.close();
            } catch (IOException ignorada) {
                // El temporal se borra enseguida.
            }
            salida = null;
        }
        if (temporal != null) {
            borrar(temporal);
            temporal = null;
        }
    }

    private static void borrar(File archivo) {
        if (!archivo.delete() && archivo.exists()) Log.w(ETIQUETA, "Quedó un temporal sin borrar");
    }

    private void responderDesdeFondo(JavaScriptReplyProxy respuesta, int turno, boolean ok, String error, String donde) {
        actividad.runOnUiThread(() -> responder(respuesta, turno, ok, ok ? null : error, ok ? donde : null));
    }

    private void responder(JavaScriptReplyProxy respuesta, int turno, boolean ok, String error, String donde) {
        if (actividad.isDestroyed()) return;
        try {
            JSONObject r = new JSONObject();
            r.put("turno", turno);
            r.put("ok", ok);
            if (error != null) r.put("error", error);
            if (donde != null) r.put("donde", donde);
            respuesta.postMessage(r.toString());
        } catch (JSONException | RuntimeException e) {
            Log.w(ETIQUETA, "La página ya no recibe la respuesta", e);
        }
    }

    /** Abre un enlace https en el navegador del teléfono. */
    static boolean abrirFuera(AppCompatActivity actividad, Uri uri) {
        if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            actividad.startActivity(intent);
            return true;
        } catch (ActivityNotFoundException e) {
            Log.w(ETIQUETA, "Sin navegador", e);
            return false;
        }
    }

    private static String limpiarNombre(String propuesto) {
        String limpio = propuesto == null ? "" : propuesto.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        while (limpio.startsWith(".")) limpio = limpio.substring(1);
        if (limpio.isEmpty()) return "chiaplast";
        return limpio.length() > 120 ? limpio.substring(limpio.length() - 120) : limpio;
    }

    private static String limpiarTipo(String propuesto) {
        return propuesto != null && propuesto.matches("[a-z]+/[a-z0-9.+-]+") ? propuesto : "application/octet-stream";
    }
}
