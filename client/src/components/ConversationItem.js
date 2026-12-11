import { useMemo, useEffect } from 'react'
import { convertTimestampToReadable, formatFileSize } from '../dataProcessing/dataProcessing';
import { isAttachmentType, isImageType } from '../config/attachmentConfig';
import sendingSVG from "../assets/sending_msg_svg.svg";
import alertSVG from "../assets/alert_svg.svg";
import { CheckIcon, DoubleCheckIcon, DownloadIcon, FileIcon } from "./icons";

// Sent ✓ / delivered ✓✓ (grey), read ✓✓ (green, via CSS)
const Ticks = ({ double }) => double ? <DoubleCheckIcon size={18} className="ui-icon-bold" /> : <CheckIcon size={15} className="ui-icon-bold" />;

function ConversationItem(props) {
  const { fromMe, plainMsg, timestamp, type, imageBlob, status, progress, fileSize, downloaded, gone } = props.chat;
  // Downloaded without a local copy = it went to the device (older records lack savedToDisk)
  const savedToDisk = props.chat.savedToDisk || (!fromMe && downloaded && !imageBlob);
  const { fileDownload, downloadStatus, downloadProgress, receipt } = props;

  // A sent message is delivered / read once the receipt time reaches it (both are server times)
  const tick = fromMe && (!status || status === "sent")
    ? (receipt?.r >= timestamp ? "read" : receipt?.d >= timestamp ? "delivered" : "sent")
    : null;

  const isAttachment = isAttachmentType(type);

  // Only images with a local blob are rendered inline. Every other file is a download card.
  const showImage = isImageType(type) && !!imageBlob;

  // Can the user get the file right now?
  // - a local copy exists (small file / own upload), or
  // - it is an incoming file that is still on the server
  const canDownload = !!imageBlob || (!fromMe && !savedToDisk && !gone);

  const imageUrl = useMemo(() => {
    if (!showImage)
      return null;

    return URL.createObjectURL(imageBlob);
  }, [imageBlob, showImage]);

  useEffect(() => {
    return () => {
      if (imageUrl)
        URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  // Triggering the download method in conversationPage.js
  const handleDownloadBtn = () => {
    fileDownload(props.chat);
  }

  const isUploading = fromMe && status === "sending";
  const subText =
    downloadStatus === "downloading"
      ? (downloadProgress >= 100 ? "Verifying…" : `Downloading ${downloadProgress ?? 0}%`) :
      downloadStatus === "failed" ? "Download failed. Tap to retry" :
        isUploading && progress != null ? `Uploading ${progress}%` :
          savedToDisk ? "Saved to your device" :
            gone && !imageBlob ? "No longer available" :
            fileSize ? formatFileSize(fileSize) : "";

  return (
    <div className={`d-flex flex-column align-items-${fromMe ? "end" : "start"} mb-4`}>
      <div className={`chat-bubble ${fromMe && !isAttachment ? "is-mine" : ""}`} title={isAttachment ? plainMsg : ""}>
        {isAttachment ? (
          showImage ? (
            <img className="chat-image" src={imageUrl} alt="attachment" onClick={handleDownloadBtn} />
          ) : (
            <button
              type="button"
              className="attachment-download-card"
              onClick={handleDownloadBtn}
              disabled={downloadStatus === "downloading" || !canDownload}
              aria-label={
                downloadStatus === "failed"
                  ? `Retry downloading ${plainMsg}`
                  : `Download ${plainMsg}`
              }
            >
              <span className="attachment-file-icon"><FileIcon size={24} /></span>

              <span className="attachment-file-text">
                <span className="attachment-file-name">{plainMsg}</span>
                {subText && <span className="attachment-file-sub">{subText}</span>}
              </span>

              <span className="attachment-download-icon">
                {downloadStatus === "downloading" ? (
                  <img src={sendingSVG} alt="Downloading" className="sending-status-icon" />
                ) : downloadStatus === "failed" ? (
                  <img src={alertSVG} alt="Download failed" />
                ) : savedToDisk && !imageBlob ? (
                  <CheckIcon size={22} />
                ) : canDownload ? (
                  <DownloadIcon size={22} />
                ) : null}
              </span>
            </button>
          )
        ) : (
          <p className="mb-0">{plainMsg}</p>
        )}
      </div>

      <div className="d-flex align-items-center gap-2 mt-1 mx-2">
        <small className="text-body-secondary">
          {convertTimestampToReadable(timestamp)}
        </small>

        {fromMe && (tick || status) && (
          <>
            <span className="status-separator">•</span>

            <div className={`message-status ${tick ? `is-${tick}` : ""}`} title={tick || status}>
              {status === "sending" && (
                <>
                  <img src={sendingSVG} alt="Sending" className="sending-status-icon" />
                  {progress != null && <small className="text-body-secondary ms-1">{progress}%</small>}
                </>
              )}

              {tick && <Ticks double={tick !== "sent"} />}

              {status === "failed" && (
                <img src={alertSVG} alt="Failed" className="message-status-icon" />
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default ConversationItem