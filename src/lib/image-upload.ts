export async function compressImageFileForUpload(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<File> {
  if (typeof window === "undefined" || !file.type.startsWith("image/")) {
    return file;
  }
  // Skip compression for already-small images (under 350 KB)
  if (file.size <= 350 * 1024) {
    return file;
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            resolve(file);
            return;
          }
          const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
          resolve(
            new File([blob], `${baseName}.jpg`, {
              type: "image/jpeg",
              lastModified: Date.now(),
            })
          );
        },
        "image/jpeg",
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export const MAX_CUSTOMER_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB

/**
 * Captures a lightweight JPEG thumbnail (~60–120 KB) from the first visible
 * frame of a video file directly in the browser so Bags & Job Cards always
 * have a crisp still photo even when a customer uploads only a video.
 */
export async function captureVideoThumbnail(
  videoFile: File,
  maxDimension = 960,
  quality = 0.8
): Promise<File | null> {
  if (typeof window === "undefined") return null;
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const objectUrl = URL.createObjectURL(videoFile);
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    const timer = setTimeout(() => finish(null), 6000);

    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.src = objectUrl;

    video.onloadedmetadata = () => {
      try {
        video.currentTime = Math.min(0.4, Math.max(0, (video.duration || 1) * 0.1));
      } catch {
        video.currentTime = 0;
      }
    };

    video.onseeked = () => {
      clearTimeout(timer);
      try {
        let width = video.videoWidth || 640;
        let height = video.videoHeight || 640;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return finish(null);
        ctx.drawImage(video, 0, 0, width, height);
        canvas.toBlob(
          (blob) => {
            if (!blob) return finish(null);
            const baseName = videoFile.name.replace(/\.[^.]+$/, "") || "video_thumb";
            finish(
              new File([blob], `${baseName}_thumb.jpg`, {
                type: "image/jpeg",
                lastModified: Date.now(),
              })
            );
          },
          "image/jpeg",
          quality
        );
      } catch {
        finish(null);
      }
    };

    video.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
  });
}

export async function safeParseJsonResponse<T = Record<string, unknown>>(
  res: Response
): Promise<T> {
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      res.status === 413
        ? "File is too large for upload (413). Please try a smaller photo."
        : text.slice(0, 140) || `Server returned status ${res.status}`
    );
  }
}
