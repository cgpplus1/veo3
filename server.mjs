import express from "express";
import bodyParser from "body-parser";
import cors from "cors";
import multer from "multer";
import fs from "fs";
import path from "path";
import { exec } from "child_process";
import { GoogleGenAI } from "@google/genai";

const app = express();
app.use(cors());
app.use(bodyParser.json());

const upload = multer({ dest: "uploads/" });

// 📂 pastikan folder outputs dan temp ada
const outputDir = path.join(process.cwd(), "outputs");
const tempDir = path.join(process.cwd(), "temp");

if (!fs.existsSync(outputDir)) {
  fs.mkdirSync(outputDir);
}
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir);
}

// serve outputs folder
// serve outputs folder as mp4
app.use("/outputs", express.static("outputs", {
  setHeaders: (res, filePath) => {
    if (path.extname(filePath) === ".mp4") {
      res.setHeader("Content-Type", "video/mp4");
    }
  }
}));

// serve index.html dan file statis di root project
app.use(express.static(process.cwd()));

let ai;

// 🔧 Helper function untuk cek FFmpeg
function checkFFmpegInstallation() {
  return new Promise((resolve) => {
    exec('ffmpeg -version', (err) => {
      if (err) {
        console.error('❌ FFmpeg not found! Please install FFmpeg first.');
        resolve(false);
      } else {
        console.log('✅ FFmpeg detected');
        resolve(true);
      }
    });
  });
}

function checkFFprobeInstallation() {
  return new Promise((resolve) => {
    exec('ffprobe -version', (err) => {
      if (err) {
        console.error('❌ FFprobe not found! Please install FFmpeg with FFprobe.');
        resolve(false);
      } else {
        console.log('✅ FFprobe detected');
        resolve(true);
      }
    });
  });
}

// === SET API KEY ===
app.post("/set-key", (req, res) => {
  const { apiKey } = req.body;
  if (!apiKey) return res.status(400).json({ error: "API Key required" });

  ai = new GoogleGenAI({ apiKey });
  console.log("✅ API Key set");
  return res.json({ success: true });
});

// === GENERATE VIDEO ===
app.post("/generate", upload.single("image"), async (req, res) => {
  try {
    if (!ai) return res.status(400).json({ error: "API Key not set" });

    // 🔧 Cek FFmpeg installation
    const ffmpegOK = await checkFFmpegInstallation();
    const ffprobeOK = await checkFFprobeInstallation();
    
    if (!ffmpegOK || !ffprobeOK) {
      return res.status(500).json({ 
        error: "FFmpeg/FFprobe not installed. Please install FFmpeg to enable 4K conversion." 
      });
    }

    const { prompt, resolution, model } = req.body;
    if (!prompt) return res.status(400).json({ error: "Prompt required" });

    const resolutions = {
      "1080x1920": { width: 1080, height: 1920 },
      "720x1280": { width: 720, height: 1280 },
      "540x960": { width: 540, height: 960 },
      "360x640": { width: 360, height: 640 },
      "4k": { width: 3840, height: 2160 },
    };
    const size = resolutions[resolution] || resolutions["720x1280"];

    let imagePayload;
    if (req.file) {
      const bytes = fs.readFileSync(req.file.path);
      imagePayload = {
        imageBytes: bytes.toString("base64"),
        mimeType: req.file.mimetype,
      };
      console.log("🖼️ Using image input:", req.file.originalname);
    }

    console.log(`🎬 Model: ${model} | Resolution: ${resolution}`);

    // Panggil API
    let operation = await ai.models.generateVideos({
      model: model || "veo-3.0-generate-preview",
      prompt,
      image: imagePayload,
      parameters: {
        duration: 6,
        size,
        frameRate: 60,
      },
    });

    // ✅ Polling status (pakai object operation langsung)
    while (!operation.done) {
      console.log("⏳ Waiting for video generation...");
      await new Promise((r) => setTimeout(r, 10000));
      operation = await ai.operations.getVideosOperation({ operation });
    }

    if (operation.response?.generatedVideos?.[0]?.video) {
      const fileId = operation.response.generatedVideos[0].video;
      const tempFilename = `temp_${Date.now()}.mp4`;
      const finalFilename = `generated_4k_60fps_${Date.now()}.mp4`;
      
      // ⚠️ Download ke folder TEMP dulu (bukan langsung ke outputs)
      const tempPath = path.join(tempDir, tempFilename);
      const finalPath = path.join(outputDir, finalFilename);

      try {
        console.log("📥 Starting download from Google AI...");
        console.log("🆔 File ID:", fileId);
        console.log("📁 Download path:", tempPath);
        
        // 🔄 Retry mechanism untuk download
        let downloadSuccess = false;
        let retryCount = 0;
        const maxRetries = 3;
        
        while (!downloadSuccess && retryCount < maxRetries) {
          try {
            console.log(`📥 Download attempt ${retryCount + 1}/${maxRetries}...`);
            
            await ai.files.download({ file: fileId, downloadPath: tempPath });
            
            // ✅ Tunggu sebentar setelah download
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // ✅ Cek apakah file benar-benar ada
            if (fs.existsSync(tempPath)) {
              const fileStats = fs.statSync(tempPath);
              console.log(`📊 Downloaded file size: ${(fileStats.size / 1024 / 1024).toFixed(2)} MB`);
              
              if (fileStats.size > 0) {
                downloadSuccess = true;
                console.log("✅ Download successful!");
              } else {
                console.log("⚠️ Downloaded file is empty, retrying...");
                // Hapus file kosong
                fs.unlinkSync(tempPath);
              }
            } else {
              console.log("⚠️ Downloaded file not found, retrying...");
            }
            
          } catch (downloadErr) {
            console.error(`❌ Download attempt ${retryCount + 1} failed:`, downloadErr.message);
            // Hapus file partial jika ada
            if (fs.existsSync(tempPath)) {
              fs.unlinkSync(tempPath);
            }
          }
          
          retryCount++;
          
          // Tunggu sebelum retry
          if (!downloadSuccess && retryCount < maxRetries) {
            console.log(`⏳ Waiting 3 seconds before retry...`);
            await new Promise(resolve => setTimeout(resolve, 3000));
          }
        }
        
        if (!downloadSuccess) {
          throw new Error("Failed to download file after 3 attempts");
        }
        
        console.log("📥 Video downloaded to temp:", tempPath);
        
        // ✅ Validasi file yang di-download
        const fileStats = fs.statSync(tempPath);
        if (fileStats.size === 0) {
          throw new Error("Downloaded file is empty");
        }
        
        // ⏳ Tunggu lebih lama untuk memastikan file sudah fully written
        console.log("⏳ Waiting for file to be fully written...");
        await new Promise(resolve => setTimeout(resolve, 5000));
        
        // 🔍 Cek file integrity dengan ffprobe dulu
        console.log("🔍 Checking file integrity...");
        const ffprobePath = "ffprobe";
        const probeCommand = `"${ffprobePath}" -v error -select_streams v:0 -count_packets -show_entries stream=nb_read_packets -of csv=p=0 "${tempPath}"`;
        
        await new Promise((resolve, reject) => {
          exec(probeCommand, { timeout: 30000 }, (err, stdout, stderr) => {
            if (err) {
              console.error("❌ File integrity check failed:", err.message);
              console.error("FFprobe stderr:", stderr);
              reject(new Error("Video file is corrupted or incomplete"));
            } else {
              const packetCount = parseInt(stdout.trim());
              console.log(`✅ File integrity check passed - ${packetCount} video packets found`);
              resolve();
            }
          });
        });

        // 🎥 Convert ke 4K 60fps dan simpan ke outputs
        const ffmpegPath = "ffmpeg";
        
        // FFmpeg command yang lebih robust dengan error handling
        const ffmpegCommand = `"${ffmpegPath}" -y -i "${tempPath}" -vf "scale=3840:2160:flags=lanczos,fps=60" -c:v libx264 -preset medium -crf 20 -c:a aac -b:a 128k -movflags +faststart -max_muxing_queue_size 9999 "${finalPath}"`;
        
        console.log("🔄 Converting to 4K 60fps...");
        console.log("🖥️ FFmpeg command:", ffmpegCommand);
        
        exec(ffmpegCommand, { timeout: 300000 }, (err, stdout, stderr) => {
          if (err) {
            console.error("❌ Error converting to 4K 60fps:", err.message);
            console.error("FFmpeg stderr:", stderr);
            
            // Hapus file temp jika gagal
            if (fs.existsSync(tempPath)) {
              fs.unlinkSync(tempPath);
            }
            
            return res.status(500).json({ error: "4K conversion failed: " + err.message });
          } else {
            console.log("✅ Video converted to 4K 60fps:", finalPath);
            
            // ✅ Validasi file output
            if (fs.existsSync(finalPath)) {
              const outputStats = fs.statSync(finalPath);
              console.log(`📊 4K output file size: ${(outputStats.size / 1024 / 1024).toFixed(2)} MB`);
              
              // 🗑️ Hapus file temp setelah berhasil convert
              if (fs.existsSync(tempPath)) {
                fs.unlinkSync(tempPath);
                console.log("🗑️ Temp file deleted:", tempPath);
              }

              // 🗑️ Jadwalkan hapus otomatis file final setelah 10 menit (karena file 4K lebih besar)
              setTimeout(() => {
                if (fs.existsSync(finalPath)) {
                  fs.unlinkSync(finalPath);
                  console.log(`🗑️ File ${path.basename(finalPath)} deleted automatically after 10 minutes.`);
                }
              }, 10 * 60 * 1000);

              return res.json({ 
                success: true, 
                url: `/outputs/${finalFilename}`,
                message: "Video successfully converted to 4K 60fps",
                fileSize: `${(outputStats.size / 1024 / 1024).toFixed(2)} MB`
              });
            } else {
              return res.status(500).json({ error: "4K conversion completed but output file not found" });
            }
          }
        });
        
      } catch (downloadError) {
        console.error("❌ Error during download/validation:", downloadError);
        
        // Hapus file temp jika ada error
        if (fs.existsSync(tempPath)) {
          fs.unlinkSync(tempPath);
        }
        
        // 🔄 Fallback: coba download langsung ke outputs tanpa conversion
        console.log("🔄 Attempting fallback: direct download without 4K conversion...");
        const fallbackFilename = `generated_original_${Date.now()}.mp4`;
        const fallbackPath = path.join(outputDir, fallbackFilename);
        
        try {
          await ai.files.download({ file: fileId, downloadPath: fallbackPath });
          
          if (fs.existsSync(fallbackPath)) {
            const fallbackStats = fs.statSync(fallbackPath);
            if (fallbackStats.size > 0) {
              console.log("✅ Fallback download successful (original quality)");
              
              // Auto-delete after 10 minutes
              setTimeout(() => {
                if (fs.existsSync(fallbackPath)) {
                  fs.unlinkSync(fallbackPath);
                  console.log(`🗑️ Fallback file ${path.basename(fallbackPath)} deleted automatically.`);
                }
              }, 10 * 60 * 1000);
              
              return res.json({ 
                success: true, 
                url: `/outputs/${fallbackFilename}`,
                message: "Video generated (original quality - 4K conversion failed)",
                warning: "4K conversion failed, serving original quality",
                fileSize: `${(fallbackStats.size / 1024 / 1024).toFixed(2)} MB`
              });
            }
          }
          
          throw new Error("Fallback download also failed");
          
        } catch (fallbackError) {
          console.error("❌ Fallback download also failed:", fallbackError);
          return res.status(500).json({ error: "Both 4K conversion and fallback download failed: " + downloadError.message });
        }
      }

    } else {
      res.status(500).json({ error: "Video not generated" });
    }
  } catch (err) {
    console.error("❌ Error generating video:");
    console.dir(err, { depth: null });
    res.status(500).json({ error: err.message || "Unknown error" });
  }
});

const port = 3000;
const host = "0.0.0.0";
const url = `http://localhost:${port}/index.html`;

app.listen(port, host, async () => {
  console.log(`🚀 Veo3 Server running on ${url}`);
  
  // 🔧 Startup checks
  console.log('🔍 Checking system requirements...');
  await checkFFmpegInstallation();
  await checkFFprobeInstallation();

  // 🚀 Otomatis buka browser ke index.html
  const start =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
      ? "start"
      : "xdg-open";
  exec(`${start} ${url}`);
});