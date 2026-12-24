const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fatal = (msg) => Object.assign(new Error(msg), { fatal: true });

// Asks GCS how many bytes of the session it has already persisted
async function committedBytes(url, total) {
    const res = await fetch(url, { method: "PUT", headers: { "Content-Range": `bytes */${total}` } });
    if (res.status === 200 || res.status === 201) return total;
    if (res.status === 308) {
        const range = res.headers.get("Range"); // "bytes=0-N" (inclusive)
        return range ? Number(range.split("-")[1]) + 1 : 0;
    }
    throw new Error(`Upload status check failed (${res.status})`);
}

const abortError = () => Object.assign(new Error("Upload cancelled"), { fatal: true, name: "AbortError" });

// One PUT. XHR (not fetch) because only XHR reports upload progress.
function put(url, range, body, onProgress, signal) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        const xhr = new XMLHttpRequest();
        const abort = () => xhr.abort();
        const done = (fn) => () => { signal?.removeEventListener("abort", abort); fn(); };
        xhr.open("PUT", url);
        xhr.setRequestHeader("Content-Range", range);
        if (onProgress) xhr.upload.onprogress = (e) => onProgress(e.loaded);
        xhr.onload = done(() => resolve(xhr.status));
        xhr.onerror = xhr.ontimeout = done(() => reject(new Error("Network error")));
        xhr.onabort = done(() => reject(abortError()));
        signal?.addEventListener("abort", abort);
        xhr.send(body);
    });
}

/*
  Uploads one chunk: bytes (Uint8Array) or a File/Blob, which the browser streams from disk
  without loading it into memory. On a network error it asks GCS where it got to and resumes from there.
  onProgress(bytes of this chunk sent so far; never steps back when a retry resumes) and an AbortSignal are optional.
*/
export async function uploadChunk(url, chunk, offset, total, { onProgress, signal } = {}) {
    const isBlob = typeof Blob !== "undefined" && chunk instanceof Blob;
    const chunkEnd = offset + (isBlob ? chunk.size : chunk.length);
    let start = offset;
    let best = 0;
    const report = onProgress && ((sent) => onProgress(best = Math.max(best, sent)));
    let lastError = new Error("Upload failed");

    for (let attempt = 0; attempt < 5; attempt++) {
        if (signal?.aborted) throw abortError();
        try {
            if (attempt > 0) {
                await sleep(1000 * 2 ** (attempt - 1));
                start = Math.max(offset, await committedBytes(url, total));
                if (start >= chunkEnd) return; // it actually made it
            }

            const sent = start - offset;
            const status = await put(url, `bytes ${start}-${chunkEnd - 1}/${total}`, isBlob ? chunk.slice(sent) : chunk.subarray(sent),
                report && ((loaded) => report(sent + loaded)), signal);

            // 308 = chunk accepted, more expected. 200/201 = upload complete.
            if ((status >= 200 && status < 300) || (status === 308 && chunkEnd < total)) return;

            if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
                throw fatal(`Upload rejected (${status})`);
            }
            lastError = new Error(`Upload failed (${status})`);
        } catch (err) {
            if (err.fatal) throw err;
            lastError = err;
        }
    }
    throw lastError;
}