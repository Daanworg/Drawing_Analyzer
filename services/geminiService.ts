import { GoogleGenAI, Type } from "@google/genai";
import * as pdfjsLib from 'pdfjs-dist/build/pdf.mjs';
import { Plan, WorkOrder } from '../types';
import { AGENT_PROMPTS } from "./agents";

const pdfjsWorkerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.mjs';
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerSrc;
}

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

async function callGemini(systemInstruction: string, prompt: string, images?: { base64: string; mimeType: string }[], schema?: any) {
  try {
    const imageParts = images ? images.map(img => ({
        inlineData: { data: img.base64, mimeType: img.mimeType },
    })) : [];

    const textPart = { text: prompt };
    const parts = [...imageParts, textPart];

    const config: any = {
      systemInstruction,
      temperature: 0.0,
    };
    
    if (schema) {
      config.responseMimeType = "application/json";
      if (typeof schema === 'object' && schema !== null) {
        config.responseSchema = schema;
      }
    }

    const response = await ai.models.generateContent({
        model: 'gemini-2.5-pro',
        contents: { parts },
        config
    });

    const rawResult = response.text;

    if (config.responseMimeType === "application/json") {
      try {
        return { rawResult, result: JSON.parse(rawResult) };
      } catch (e) {
         console.error("Failed to parse JSON response directly:", e);
         throw new Error("Received malformed JSON from the API despite requesting JSON output.");
      }
    }
    
    // Fallback for text responses that might contain a JSON block for agents that don't have a strict schema
    const jsonRegex = /```json\s*([\s\S]*?)\s*```/;
    const match = rawResult.match(jsonRegex);
    if (match && match[1]) {
      return { rawResult, result: JSON.parse(match[1]) };
    }
    
    if (!schema) return { rawResult, result: rawResult };

    throw new Error("Could not find a valid JSON block in the response.");

  } catch (error) {
    console.error('Gemini API call failed:', error);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Gemini API Error: ${message}`);
  }
}

export async function getPdfPages(file: File): Promise<pdfjsLib.PDFDocumentProxy> {
  const arrayBuffer = await file.arrayBuffer();
  return pdfjsLib.getDocument(arrayBuffer).promise;
}

export async function preliminaryPageCheck(page: pdfjsLib.PDFPageProxy): Promise<boolean> {
    const scale = 0.1;
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return true;
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: context, viewport }).promise;
    const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
    const data = imageData.data;
    let nonWhitePixelCount = 0;
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 10 && (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250)) {
            nonWhitePixelCount++;
        }
    }
    return (nonWhitePixelCount / (canvas.width * canvas.height)) > 0.01;
}

async function renderPageToCanvas(page: pdfjsLib.PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Could not get canvas context');
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    await page.render({ canvasContext: context, viewport }).promise;
    return canvas;
}

export async function preparePageImages(page: pdfjsLib.PDFPageProxy): Promise<{ lowResImage: { base64: string, mimeType: string }, highResSlices: { base64: string, mimeType: string }[] }> {
    const lowResCanvas = await renderPageToCanvas(page, 0.5);
    const highResCanvas = await renderPageToCanvas(page, 2.0);
    const mimeType = 'image/jpeg';
    const quality = 0.8;

    const lowResDataUrl = lowResCanvas.toDataURL(mimeType, quality);
    const lowResImage = { base64: lowResDataUrl.split(',')[1], mimeType };
    
    const highResSlices = [];
    const numSlicesX = 3;
    const numSlicesY = 2;
    const overlapRatio = 0.15;
    
    const baseWidth = highResCanvas.width / numSlicesX;
    const baseHeight = highResCanvas.height / numSlicesY;
    const overlapX = Math.floor(baseWidth * overlapRatio);
    const overlapY = Math.floor(baseHeight * overlapRatio);

    for (let y = 0; y < numSlicesY; y++) {
        for (let x = 0; x < numSlicesX; x++) {
            const sx = Math.max(0, x * baseWidth - overlapX);
            const sy = Math.max(0, y * baseHeight - overlapY);
            const sWidth = baseWidth + (x > 0 ? overlapX : 0) + (x < numSlicesX - 1 ? overlapX : 0);
            const sHeight = baseHeight + (y > 0 ? overlapY : 0) + (y < numSlicesY - 1 ? overlapY : 0);
            
            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width = sWidth;
            sliceCanvas.height = sHeight;
            sliceCanvas.getContext('2d')?.drawImage(highResCanvas, sx, sy, sWidth, sHeight, 0, 0, sWidth, sHeight);
            
            const dataUrl = sliceCanvas.toDataURL(mimeType, quality);
            highResSlices.push({ base64: dataUrl.split(',')[1], mimeType });
        }
    }
    
    return { lowResImage, highResSlices };
}

export async function runCognitiveDispatcher(lowResBase64: string): Promise<WorkOrder> {
    const prompt = "Analyze the provided schematic overview and generate the work plan.";
    const schema = {
        type: Type.OBJECT,
        properties: {
            plan: {
                type: Type.OBJECT,
                properties: {
                    discipline: { type: Type.STRING },
                    drawing_type: { type: Type.STRING },
                    summary: { type: Type.STRING }
                },
                required: ["discipline", "drawing_type", "summary"]
            },
            execution_agents: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
            }
        },
        required: ["plan", "execution_agents"]
    };
    const { result } = await callGemini(AGENT_PROMPTS.Cognitive_Dispatcher, prompt, [{ base64: lowResBase64, mimeType: 'image/jpeg' }], schema);
    return result as WorkOrder;
}

export async function runSpecialistAgent(agentName: string, highResSlicesBase64: string[]): Promise<{ rawResult: string, result: any }> {
    const systemInstruction = AGENT_PROMPTS[agentName];
    if (!systemInstruction) throw new Error(`No prompt found for agent: ${agentName}`);
    
    const prompt = `You are the ${agentName}. Analyze the provided high-resolution schematic slices and perform your specialized task. Output only a single, valid JSON object with your findings.`;
    const images = highResSlicesBase64.map(base64 => ({ base64, mimeType: 'image/jpeg' }));
    
    return callGemini(systemInstruction, prompt, images, true);
}

export async function runChiefEngineer(
  plan: Plan,
  successfulResults: { agent: string; result: any }[],
  failedAgents: { agent: string; error?: string }[]
): Promise<any> {
    const failedAgentsInfo = failedAgents.length > 0 
        ? `
---
**Failed Agents (Data Not Available):**
The following agents failed to produce a result and their data is missing from this synthesis.
${JSON.stringify(failedAgents.map(a => a.agent), null, 2)}
---
`
        : '';

    const prompt = `Synthesize the following agent results based on the initial plan.
    
    **Initial Plan:**
    ${JSON.stringify(plan, null, 2)}
    
    **Successful Agent Results:**
    ${JSON.stringify(successfulResults, null, 2)}
    ${failedAgentsInfo}
    Now, generate the final, comprehensive report.`;
    
    const { result } = await callGemini(AGENT_PROMPTS.Chief_Engineer, prompt, [], true);
    return result;
}
