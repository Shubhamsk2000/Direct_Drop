import { useState, useRef, useEffect } from "react";
import { useSocket } from "../provider/SocketContext.jsx";
import { useP2PSender } from "../hooks/useP2PSender.js";
import { motion, AnimatePresence } from "framer-motion";
import ConnectionStatus from "../components/ConnectionStatus.jsx";
import { CheckCircle, FileUp, RefreshCw, X, Send, Loader, Ban } from "lucide-react";

// Stable React key per picked File, so rows keep their identity when reordered.
const fileKeys = new WeakMap();
let nextFileKey = 0;
const keyOf = (file) => {
  if (!fileKeys.has(file)) fileKeys.set(file, ++nextFileKey);
  return fileKeys.get(file);
};

const P2PSend = () => {
  const { socket, roomId, setRoomId, setCodeExpiresAt, connected, peerConnected, peerOffline, connectionError, clearError } = useSocket();
  const [generatingCode, setGeneratingCode] = useState(false);
  const [files, setFiles] = useState([]);
  // Files delivered in earlier batches of this room, newest first.
  const [sentFiles, setSentFiles] = useState([]);

  const fileInputRef = useRef(null);

  const {
    sendFiles,
    cancelTransfer,
    reconnect,
    filesProgress,
    currentFileIndex,
    state: transferState,
    error: transferError,
    dataChannelReady,
    resetTransfer,
    reconnectAttempt,
    waitingForPeer,
    maxReconnectAttempts,
    canResume
  } = useP2PSender(socket, roomId, { peerConnected, peerOffline });

  // An interrupted batch keeps its progress on screen until it resumes or is discarded.
  const showProgress = transferState === "sending" || transferState === "reconnecting" || canResume;
  // Files can be edited whenever no batch is in flight or waiting to resume.
  const canEditFiles = !["sending", "complete", "reconnecting"].includes(transferState) && !canResume;

  // Newest first: files still to send (in sending order, so the active one leads),
  // then this batch's sent files, then those of earlier batches.
  const batchFiles = files.map((file, index) => ({
    file,
    key: keyOf(file),
    progress: filesProgress[index] || 0,
    active: transferState === "sending" && index === currentFileIndex,
    done: transferState === "complete" || (showProgress && filesProgress[index] === 100),
  }));
  const fileList = [
    ...batchFiles.filter((item) => !item.done),
    ...batchFiles.filter((item) => item.done).reverse(),
    ...sentFiles.map((file) => ({ file, key: keyOf(file), progress: 100, done: true, sent: true })),
  ];

  // Show the top of the list when files are added or a batch starts.
  const listRef = useRef(null);
  const isSending = transferState === "sending";
  useEffect(() => {
    listRef.current?.scrollTo({ top: 0 });
  }, [files.length, isSending]);

  // The history belongs to the room.
  useEffect(() => {
    if (!roomId) setSentFiles([]);
  }, [roomId]);

  const handleReset = () => {
    // Keep what was delivered on screen (progress is 100 only once acknowledged).
    const delivered = files.filter((_, index) => filesProgress[index] === 100).reverse();
    setSentFiles(prev => [...delivered, ...prev]);
    setFiles([]);
    resetTransfer();
  };

  // Keep the selected files so the same batch can be retried.
  const handleRetry = () => {
    if (dataChannelReady) resetTransfer();
    else reconnect();
  };

  const handleCreateRoom = () => {
    if (!connected || roomId) return;
    clearError();
    setGeneratingCode(true);
    socket.emit("create-room");
  };

  useEffect(() => {
    if (!socket) return;

    const handleGenerated = (code, { expiresInMs } = {}) => {
      setRoomId(code);
      setCodeExpiresAt(expiresInMs ? Date.now() + expiresInMs : null);
      setGeneratingCode(false);
    };

    socket.on("generated-code", handleGenerated);
    return () => socket.off("generated-code", handleGenerated);
  }, [socket, setRoomId, setCodeExpiresAt]);

  const handleFileChange = (e) => {
    const selectedFiles = Array.from(e.target.files || []);
    // Let the same file be picked again after it was removed.
    e.target.value = "";
    // Add on top of the current selection, skipping files that are already in it.
    const fileKey = (f) => `${f.name}|${f.size}|${f.lastModified}`;
    setFiles(prev => {
      const existing = new Set(prev.map(fileKey));
      return [...selectedFiles.filter(f => !existing.has(fileKey(f))), ...prev];
    });
  };

  const removeFile = (file) => {
    setFiles(prev => prev.filter((f) => f !== file));
  };

  const triggerFileInput = () => fileInputRef.current?.click();

  const handleSend = () => {
    if (files.length === 0) {
      console.warn("No files selected");
      return;
    }

    if (!dataChannelReady) {
      console.warn("Data channel not ready");
      alert("Connection not ready. Please wait...");
      return;
    }

    console.log("Starting file transfer");
    sendFiles(files);
  };

  return (
    <div className="flex flex-col items-center max-w-2xl mx-auto">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center mb-8"
      >
        <h1 className="text-3xl font-bold mb-2">Send Files</h1>
        <p className="text-gray-600">
          Generate a code, share it, and send multiple files at once!
        </p>
      </motion.div>

      <div className="card w-full p-6">
        <ConnectionStatus
          connected={connected}
          roomId={roomId}
          peerConnected={peerConnected}
          connectionError={connectionError}
          isSender={true}
        />

        {!roomId ? (
          <div className="mt-8 flex flex-col items-center">
            <button
              className="bg-blue-600 hover:bg-blue-700 px-6 py-3 text-lg rounded-lg text-white disabled:bg-blue-300 cursor-pointer"
              disabled={!connected || generatingCode}
              onClick={handleCreateRoom}
            >
              {generatingCode ? (
                <>
                  <RefreshCw className="w-5 h-5 animate-spin inline mr-2" />
                  Generating...
                </>
              ) : (
                "Generate Code"
              )}
            </button>
          </div>
        ) : (
          <div className="mt-8 space-y-6">
            {peerConnected ? (
              <>
                <div className="flex items-center justify-center gap-2 text-green-600">
                  <CheckCircle className="h-6 w-6" />
                  <span className="font-medium">Connected to receiver</span>
                </div>

                {/* File Selection Area */}
                <div className="border-2 border-dashed border-gray-300 rounded-lg p-6">
                  <input
                    type="file"
                    ref={fileInputRef}
                    multiple
                    onChange={handleFileChange}
                    className="hidden"
                  />

                  {files.length === 0 ? (
                    <div className="text-center space-y-4">
                      <FileUp className="h-12 w-12 text-gray-400 mx-auto" />
                      <div>
                        <p className="text-lg font-medium">Choose files to send</p>
                        <p className="text-sm text-gray-500">Select multiple files at once</p>
                      </div>
                      <button
                        onClick={triggerFileInput}
                        className="bg-gray-100 hover:bg-gray-200 px-4 py-2 rounded-lg"
                      >
                        Select Files
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="font-semibold text-lg">
                          {files.length} file{files.length > 1 ? 's' : ''} selected
                        </h3>
                        {canEditFiles && (
                          <button
                            onClick={triggerFileInput}
                            className="text-sm text-blue-600 hover:underline"
                          >
                            Add more
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Fixed-height list: older files scroll instead of growing the page */}
                  {fileList.length > 0 && (
                    <motion.div
                      ref={listRef}
                      layoutScroll
                      className={`relative max-h-96 overflow-y-auto overflow-x-hidden overscroll-contain space-y-3 pr-1 ${files.length === 0 ? "mt-6" : ""}`}
                    >
                      <AnimatePresence initial={false}>
                        {fileList.map(({ file, key, progress, active, done, sent }) => (
                          <motion.div
                            key={key}
                            layout="position"
                            initial={{ opacity: 0, y: -20 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, x: 20 }}
                            className={`border rounded-lg p-4 ${done ? "bg-green-50 border-green-300" : "bg-white"}`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex items-center gap-3 flex-1 min-w-0">
                                <FileUp className="h-5 w-5 text-blue-500 shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="font-medium truncate">{file.name}</p>
                                  <p className="text-sm text-gray-500">
                                    {(file.size / 1024 / 1024).toFixed(2)} MB
                                    {sent && " · Sent"}
                                  </p>
                                </div>
                              </div>

                              {done ? (
                                <CheckCircle className="h-5 w-5 text-green-600" />
                              ) : canEditFiles ? (
                                <button
                                  onClick={() => removeFile(file)}
                                  className="text-red-500 hover:bg-red-50 p-1 rounded"
                                >
                                  <X className="h-5 w-5" />
                                </button>
                              ) : active ? (
                                <span className="text-blue-600 text-sm font-medium">
                                  Sending...
                                </span>
                              ) : (
                                <span className="text-gray-400 text-sm">Waiting</span>
                              )}
                            </div>

                            {/* Progress bar */}
                            {showProgress && !sent && (
                              <div className="w-full bg-gray-200 rounded-full h-2 mt-4">
                                <div
                                  className={`h-2 rounded-full transition-all ${done ? 'bg-green-600' : 'bg-blue-600'}`}
                                  style={{ width: `${progress}%` }}
                                />
                              </div>
                            )}
                          </motion.div>
                        ))}
                      </AnimatePresence>
                    </motion.div>
                  )}
                </div>

                {/* Connecting */}
                {transferState === "connecting" && (
                  <div className="flex items-center justify-center gap-2 text-gray-600">
                    <Loader className="h-5 w-5 animate-spin" />
                    <span>Establishing a direct connection…</span>
                  </div>
                )}

                {/* Send Button */}
                {files.length > 0 && (transferState === "idle" || transferState === "ready") && (
                  <button
                    onClick={handleSend}
                    disabled={!dataChannelReady}
                    className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-300 disabled:cursor-not-allowed text-white py-3 rounded-lg font-medium flex items-center justify-center gap-2"
                  >
                    <Send className="h-5 w-5" />
                    Send {files.length} file{files.length > 1 ? 's' : ''}
                  </button>
                )}

                {/* Reconnecting: batch is suspended and will resume */}
                {transferState === "reconnecting" && (
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 text-center space-y-1">
                    <p className="font-semibold text-blue-800 flex items-center justify-center gap-2">
                      <Loader className="h-5 w-5 animate-spin" />
                      {waitingForPeer
                        ? "Connection interrupted — waiting…"
                        : `Reconnecting… (attempt ${reconnectAttempt} of ${maxReconnectAttempts})`}
                    </p>
                    {transferError && <p className="text-sm text-blue-700">{transferError}</p>}
                    <p className="text-sm text-gray-600">The transfer will continue where it left off.</p>
                  </div>
                )}

                {/* Cancel Button */}
                {(transferState === "sending" || transferState === "reconnecting") && (
                  <button
                    onClick={cancelTransfer}
                    className="w-full border border-red-300 text-red-700 hover:bg-red-50 py-3 rounded-lg font-medium flex items-center justify-center gap-2"
                  >
                    <Ban className="h-5 w-5" />
                    Cancel transfer
                  </button>
                )}

                {/* Cancelled State */}
                {transferState === "cancelled" && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg p-4 text-center space-y-2">
                    <p className="font-semibold text-amber-800">Transfer cancelled</p>
                    {transferError && <p className="text-sm text-amber-700">{transferError}</p>}
                    <div className="flex justify-center gap-4">
                      <button onClick={handleRetry} className="text-blue-600 hover:underline">
                        Send again
                      </button>
                      <button onClick={handleReset} className="text-gray-600 hover:underline">
                        Choose other files
                      </button>
                    </div>
                  </div>
                )}

                {/* Error State */}
                {transferState === "error" && (
                  <div className="bg-red-50 border border-red-300 rounded-lg p-4 text-center space-y-2">
                    <p className="font-semibold text-red-800">
                      {dataChannelReady ? "Transfer failed" : "Connection lost"}
                    </p>
                    {transferError && <p className="text-sm text-red-700">{transferError}</p>}
                    <div className="flex justify-center gap-4">
                      <button onClick={handleRetry} className="text-blue-600 hover:underline">
                        {dataChannelReady ? "Try again" : canResume ? "Reconnect & resume" : "Reconnect"}
                      </button>
                      {files.length > 0 && (
                        <button onClick={handleReset} className="text-gray-600 hover:underline">
                          {canResume ? "Discard transfer" : "Clear files"}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Complete State */}
                {transferState === "complete" && (
                  <div className="text-center space-y-4">
                    <div className="text-green-600 flex items-center justify-center gap-2">
                      <CheckCircle className="h-8 w-8" />
                      <span className="text-lg font-semibold">
                        All files sent successfully!
                      </span>
                    </div>
                    <button
                      onClick={handleReset}
                      className="text-blue-600 hover:underline"
                    >
                      Send more files
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="text-center space-y-3">
                <Loader className="h-12 w-12 text-blue-400 mx-auto animate-spin" />
                <p className="font-medium text-lg">Waiting for receiver to join...</p>
                {transferState === "error" && transferError && (
                  <p className="text-sm text-red-600">Last transfer failed: {transferError}</p>
                )}

              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default P2PSend;