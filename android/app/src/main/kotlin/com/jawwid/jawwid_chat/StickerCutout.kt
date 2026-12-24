package com.jawwid.jawwid_chat

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream

/**
 * PD-90 stickers: cuts the subject out of a photo with Google ML Kit subject segmentation.
 *
 * It runs on the phone: the photo is never sent anywhere. The model itself is delivered by Google
 * Play services (downloaded once, then used offline); if it is not there yet, or Play services is
 * missing, or nothing is found, or anything fails, this answers null and Dart falls back to a
 * rounded-corner crop. The person is never blocked.
 *
 * Channel `jawwid/background_remover`, method `remove` with `{ bytes: <upright PNG> }`; answers
 * PNG bytes with a transparent background, or null.
 */
object StickerCutout {
    private const val CHANNEL = "jawwid/background_remover"

    fun attach(messenger: BinaryMessenger) {
        MethodChannel(messenger, CHANNEL).setMethodCallHandler { call, result ->
            if (call.method != "remove") {
                result.notImplemented()
                return@setMethodCallHandler
            }
            val bytes = call.argument<ByteArray>("bytes")
            if (bytes == null) {
                result.success(null)
                return@setMethodCallHandler
            }
            cutOut(bytes) { png -> result.success(png) }
        }
    }

    private fun cutOut(bytes: ByteArray, done: (ByteArray?) -> Unit) {
        try {
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
            if (bitmap == null) {
                done(null)
                return
            }
            val options = SubjectSegmenterOptions.Builder().enableForegroundBitmap().build()
            val segmenter = SubjectSegmentation.getClient(options)
            segmenter.process(InputImage.fromBitmap(bitmap, 0))
                .addOnSuccessListener { result ->
                    try {
                        val foreground = result.foregroundBitmap
                        done(foreground?.let { toPng(it) })
                    } catch (e: Exception) {
                        done(null)
                    } finally {
                        segmenter.close()
                    }
                }
                .addOnFailureListener {
                    segmenter.close()
                    done(null)
                }
        } catch (e: Throwable) {
            done(null)
        }
    }

    private fun toPng(bitmap: Bitmap): ByteArray {
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        return out.toByteArray()
    }
}
