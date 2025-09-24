import React, { useEffect, useCallback, useReducer } from 'react';
import { ProcessStatus, ProcessedPdf, ProcessedPage, SelectedPage, ProcessingPhase, WorkOrder, AgentResult } from './types';
import { getPdfPages, preparePageImages, runCognitiveDispatcher, runSpecialistAgent, runChiefEngineer, preliminaryPageCheck } from './services/geminiService';
import { PROCESSING_DELAY_MS } from './constants';
import FileUpload from './components/FileUpload';
import ProcessingQueue from './components/ProcessingQueue';
import ResultDisplay from './components/ResultDisplay';
import { LogoIcon, DownloadIcon } from './components/Icons';
import ProgressBar from './components/ProgressBar';

// --- STATE MANAGEMENT AND LOGIC HOOK ---
// In a larger application, this would be in its own file (e.g., hooks/usePdfAnalysis.ts)

interface AppState {
  pdfs: ProcessedPdf[];
  isProcessing: boolean;
  selectedPdfId: string | null;
  selectedPage: SelectedPage | null;
  pdfDocs: Map<string, any>; // Caches PDFJS docs
  progress: {
    total: number;
    completed: number;
    currentFile: string;
    currentPage: number;
  };
}

type Action =
  | { type: 'ADD_FILES'; payload: File[] }
  | { type: 'START_PROCESSING' }
  | { type: 'STOP_PROCESSING' }
  | { type: 'SELECT_PDF'; payload: string }
  | { type: 'SELECT_PAGE'; payload: { pdfId: string; pageNumber: number } | null }
  | { type: 'SET_PDF_DOC'; payload: { pdfId: string; pdfDoc: any } }
  | { type: 'SET_PDF_STATUS'; payload: { pdfId: string; status: ProcessStatus; error?: string } }
  | { type: 'SET_PAGES_FOR_PDF'; payload: { pdfId: string; pages: ProcessedPage[] } }
  | { type: 'SET_PAGE_AS_SKIPPED'; payload: { pdfId: string; pageNumber: number } }
  | { type: 'SET_PAGE_IMAGES'; payload: { pdfId: string; pageNumber: number; lowResImage: string; highResSlices: string[] } }
  | { type: 'SET_WORK_ORDER'; payload: { pdfId: string; pageNumber: number; workOrder: WorkOrder } }
  | { type: 'UPDATE_AGENT_STATUS'; payload: { pdfId: string; pageNumber: number; agentResult: AgentResult } }
  | { type: 'SET_FINAL_REPORT'; payload: { pdfId: string; pageNumber: number; report: any } }
  | { type: 'SET_PAGE_ERROR'; payload: { pdfId: string; pageNumber: number; error: string } }
  | { type: 'UPDATE_PROGRESS'; payload: Partial<AppState['progress']> };

const initialState: AppState = {
  pdfs: [],
  isProcessing: false,
  selectedPdfId: null,
  selectedPage: null,
  pdfDocs: new Map(),
  progress: { total: 0, completed: 0, currentFile: '', currentPage: 0 },
};

function reducer(state: AppState, action: Action): AppState {
  const updatePageState = (pdfId: string, pageNumber: number, updates: Partial<ProcessedPage>): ProcessedPdf[] => {
    return state.pdfs.map(pdf => {
      if (pdf.id !== pdfId) return pdf;
      return {
        ...pdf,
        pages: pdf.pages.map(page => {
          if (page.pageNumber !== pageNumber) return page;
          return { ...page, ...updates };
        }),
      };
    });
  };

  switch (action.type) {
    case 'ADD_FILES': {
      const newPdfs: ProcessedPdf[] = action.payload.map(file => ({
        file, id: `${file.name}-${Date.now()}`, status: ProcessStatus.PENDING, pages: [],
      }));
      return { ...state, pdfs: [...state.pdfs, ...newPdfs] };
    }
    case 'START_PROCESSING': return { ...state, isProcessing: true };
    case 'STOP_PROCESSING': return { ...state, isProcessing: false };
    case 'SELECT_PDF': return { ...state, selectedPdfId: action.payload, selectedPage: null };
    case 'SELECT_PAGE': return { ...state, selectedPage: action.payload };
    case 'SET_PDF_DOC': return { ...state, pdfDocs: new Map(state.pdfDocs).set(action.payload.pdfId, action.payload.pdfDoc) };
    case 'SET_PDF_STATUS': return { ...state, pdfs: state.pdfs.map(p => p.id === action.payload.pdfId ? { ...p, status: action.payload.status, error: action.payload.error } : p) };
    case 'SET_PAGES_FOR_PDF': return { ...state, pdfs: state.pdfs.map(p => p.id === action.payload.pdfId ? { ...p, status: ProcessStatus.PROCESSING, pages: action.payload.pages } : p) };
    case 'SET_PAGE_AS_SKIPPED': return { ...state, pdfs: updatePageState(action.payload.pdfId, action.payload.pageNumber, { status: ProcessStatus.SKIPPED, phase: ProcessingPhase.DONE }) };
    case 'SET_PAGE_IMAGES': return { ...state, pdfs: updatePageState(action.payload.pdfId, action.payload.pageNumber, { lowResImage: action.payload.lowResImage, highResSlices: action.payload.highResSlices, phase: ProcessingPhase.PLANNING, status: ProcessStatus.PROCESSING }) };
    case 'SET_WORK_ORDER': {
      const { pdfId, pageNumber, workOrder } = action.payload;
      const executionAgents = Array.isArray(workOrder?.execution_agents) ? workOrder.execution_agents : [];
      const agentResults: AgentResult[] = executionAgents.map(agent => ({ agent, status: ProcessStatus.PENDING }));
      return { ...state, pdfs: updatePageState(pdfId, pageNumber, { workOrder, agentResults, phase: ProcessingPhase.EXECUTING }) };
    }
    case 'UPDATE_AGENT_STATUS': {
      const { pdfId, pageNumber, agentResult } = action.payload;
      const pdfToUpdate = state.pdfs.find(p => p.id === pdfId);
      if (!pdfToUpdate) return state;
      const pageToUpdate = pdfToUpdate.pages.find(p => p.pageNumber === pageNumber);
      if (!pageToUpdate) return state;

      const newAgentResults = pageToUpdate.agentResults.map(ar => ar.agent === agentResult.agent ? agentResult : ar);
      const allAgentsDone = newAgentResults.every(ar => ar.status === ProcessStatus.COMPLETED || ar.status === ProcessStatus.ERROR);
      const newPhase = allAgentsDone ? ProcessingPhase.SYNTHESIZING : pageToUpdate.phase;

      return { ...state, pdfs: updatePageState(pdfId, pageNumber, { agentResults: newAgentResults, phase: newPhase }) };
    }
    case 'SET_FINAL_REPORT': return { ...state, pdfs: updatePageState(action.payload.pdfId, action.payload.pageNumber, { finalReport: action.payload.report, phase: ProcessingPhase.DONE, status: ProcessStatus.COMPLETED }) };
    case 'SET_PAGE_ERROR': return { ...state, pdfs: updatePageState(action.payload.pdfId, action.payload.pageNumber, { error: action.payload.error, status: ProcessStatus.ERROR, phase: ProcessingPhase.DONE }) };
    case 'UPDATE_PROGRESS': return { ...state, progress: { ...state.progress, ...action.payload } };
    default: throw new Error('Unhandled action type');
  }
}

function usePdfAnalysis() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const { pdfs, isProcessing, selectedPdfId, selectedPage, pdfDocs, progress } = state;

  const initializePdf = useCallback(async (pdfToInit: ProcessedPdf) => {
    dispatch({ type: 'SET_PDF_STATUS', payload: { pdfId: pdfToInit.id, status: ProcessStatus.INITIALIZING } });
    try {
      const pdfDoc = await getPdfPages(pdfToInit.file);
      dispatch({ type: 'SET_PDF_DOC', payload: { pdfId: pdfToInit.id, pdfDoc } });
      const pages: ProcessedPage[] = Array.from({ length: pdfDoc.numPages }, (_, i) => ({
        pageNumber: i + 1, status: ProcessStatus.PENDING, phase: ProcessingPhase.QUEUED, agentResults: [],
      }));
      dispatch({ type: 'SET_PAGES_FOR_PDF', payload: { pdfId: pdfToInit.id, pages } });
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Failed to read PDF.';
      dispatch({ type: 'SET_PDF_STATUS', payload: { pdfId: pdfToInit.id, status: ProcessStatus.ERROR, error: errorMessage } });
    }
  }, []);

  const processPage = useCallback(async (pdfId: string, page: ProcessedPage) => {
    const { pageNumber, phase } = page;
    const pdfDoc = pdfDocs.get(pdfId);
    if (!pdfDoc) {
      dispatch({ type: 'SET_PAGE_ERROR', payload: { pdfId, pageNumber, error: 'PDF document not found in cache.' } });
      return;
    }

    try {
      const pdfPage = await pdfDoc.getPage(pageNumber);

      if (phase === ProcessingPhase.QUEUED) {
          const shouldProcess = await preliminaryPageCheck(pdfPage);
          if (!shouldProcess) {
              dispatch({ type: 'SET_PAGE_AS_SKIPPED', payload: { pdfId, pageNumber }});
              return;
          }
          const { lowResImage, highResSlices } = await preparePageImages(pdfPage);
          const sliceDataUrls = highResSlices.map(s => `data:${s.mimeType};base64,${s.base64}`);
          const lowResDataUrl = `data:image/jpeg;base64,${lowResImage.base64}`;
          dispatch({ type: 'SET_PAGE_IMAGES', payload: { pdfId, pageNumber, lowResImage: lowResDataUrl, highResSlices: sliceDataUrls } });
      } else if (phase === ProcessingPhase.PLANNING) {
        const workOrder = await runCognitiveDispatcher(page.lowResImage!.split(',')[1]);
        dispatch({ type: 'SET_WORK_ORDER', payload: { pdfId, pageNumber, workOrder } });
      } else if (phase === ProcessingPhase.EXECUTING) {
        const CONCURRENCY_LIMIT = 3;
        const pendingAgents = page.agentResults.filter(ar => ar.status === ProcessStatus.PENDING);
        
        for (let i = 0; i < pendingAgents.length; i += CONCURRENCY_LIMIT) {
          const batch = pendingAgents.slice(i, i + CONCURRENCY_LIMIT);
          await Promise.all(batch.map(async (agent) => {
            dispatch({ type: 'UPDATE_AGENT_STATUS', payload: { pdfId, pageNumber, agentResult: { ...agent, status: ProcessStatus.PROCESSING } } });
            try {
                const result = await runSpecialistAgent(agent.agent, page.highResSlices!.map(s => s.split(',')[1]));
                dispatch({ type: 'UPDATE_AGENT_STATUS', payload: { pdfId, pageNumber, agentResult: { ...agent, status: ProcessStatus.COMPLETED, ...result } } });
            } catch (e) {
                const errorMsg = e instanceof Error ? e.message : String(e);
                dispatch({ type: 'UPDATE_AGENT_STATUS', payload: { pdfId, pageNumber, agentResult: { ...agent, status: ProcessStatus.ERROR, error: errorMsg } } });
            }
          }));
        }
      } else if (phase === ProcessingPhase.SYNTHESIZING) {
        const successfulResults = page.agentResults
          .filter((ar) => ar.status === ProcessStatus.COMPLETED)
          .map((ar) => ({ agent: ar.agent, result: ar.result }));

        const failedAgents = page.agentResults
          .filter((ar) => ar.status === ProcessStatus.ERROR)
          .map((ar) => ({ agent: ar.agent, error: ar.error || 'Unknown agent error' }));

        if (successfulResults.length === 0 && page.agentResults.length > 0) {
          throw new Error(`All specialist agents failed. Cannot generate a report. First error: ${failedAgents[0]?.error}`);
        }

        const report = await runChiefEngineer(page.workOrder!.plan, successfulResults, failedAgents);
        dispatch({ type: 'SET_FINAL_REPORT', payload: { pdfId, pageNumber, report } });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'An unknown error occurred.';
      dispatch({ type: 'SET_PAGE_ERROR', payload: { pdfId, pageNumber, error: errorMessage } });
    }
  }, [pdfDocs]);

  useEffect(() => {
    if (!isProcessing) return;

    const findNextTask = () => {
      for (const pdf of pdfs) {
        if (pdf.status === ProcessStatus.PENDING) return { type: 'init_pdf', pdf };
        if (pdf.status === ProcessStatus.PROCESSING) {
          for (const page of pdf.pages) {
            if (page.status === ProcessStatus.PENDING || page.status === ProcessStatus.PROCESSING) {
               if (page.phase !== ProcessingPhase.DONE && page.phase !== ProcessingPhase.EXECUTING) {
                 return { type: 'process_page', pdfId: pdf.id, page };
               }
               if (page.phase === ProcessingPhase.EXECUTING && page.agentResults.some(a => a.status === ProcessStatus.PENDING)) {
                 return { type: 'process_page', pdfId: pdf.id, page };
               }
            }
          }
        }
      }
      return null;
    };

    const nextTask = findNextTask();

    if (nextTask) {
      const timer = setTimeout(() => {
        if (nextTask.type === 'init_pdf') initializePdf(nextTask.pdf);
        else if (nextTask.type === 'process_page') processPage(nextTask.pdfId, nextTask.page);
      }, PROCESSING_DELAY_MS);
      return () => clearTimeout(timer);
    } else {
      const isStillProcessing = pdfs.some(p => p.status !== ProcessStatus.COMPLETED && p.status !== ProcessStatus.ERROR && p.status !== ProcessStatus.SKIPPED);
      if (!isStillProcessing && pdfs.length > 0) {
        dispatch({ type: 'STOP_PROCESSING' });
      }
    }
  }, [isProcessing, pdfs, initializePdf, processPage]);

  useEffect(() => {
    const total = pdfs.flatMap(p => p.pages).length;
    const completed = pdfs.flatMap(p => p.pages).filter(page => page.status === ProcessStatus.COMPLETED || page.status === ProcessStatus.ERROR || page.status === ProcessStatus.SKIPPED).length;
    
    let currentFile = '';
    let currentPage = 0;
    
    const activePage = pdfs.flatMap(p => p.pages.map(page => ({...page, fileName: p.file.name}))).find(p => p.status === ProcessStatus.PROCESSING);
    if(activePage){
        currentFile = activePage.fileName;
        currentPage = activePage.pageNumber;
    } else if (completed < total && total > 0) {
       currentFile = "Preparing next task...";
       currentPage = 0;
    }

    dispatch({ type: 'UPDATE_PROGRESS', payload: { total, completed, currentFile, currentPage } });
  }, [pdfs]);
  
  const handleFilesSelected = useCallback((files: File[]) => dispatch({ type: 'ADD_FILES', payload: files }), []);
  const handleStartProcessing = () => dispatch({ type: 'START_PROCESSING' });
  const handleSelectPdf = (pdfId: string) => dispatch({ type: 'SELECT_PDF', payload: pdfId });
  const handleSelectPage = (pageNumber: number) => { if (selectedPdfId) dispatch({ type: 'SELECT_PAGE', payload: { pdfId: selectedPdfId, pageNumber } }); };

  return {
    pdfs,
    isProcessing,
    selectedPdfId,
    selectedPage,
    progress,
    handleFilesSelected,
    handleStartProcessing,
    handleSelectPdf,
    handleSelectPage
  };
}

// --- UTILITY FUNCTIONS ---

const downloadJson = (data: object, filename: string): void => {
  const jsonString = JSON.stringify(data, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
};


// --- VIEW COMPONENT ---

const App: React.FC = () => {
  const {
    pdfs,
    isProcessing,
    selectedPdfId,
    selectedPage,
    progress,
    handleFilesSelected,
    handleStartProcessing,
    handleSelectPdf,
    handleSelectPage
  } = usePdfAnalysis();

  const handleDownloadAllResults = useCallback(() => {
    const summary: { [key: string]: any } = {};
    pdfs.forEach(pdf => {
      const completedPages = pdf.pages.filter(p => p.status === ProcessStatus.COMPLETED && p.finalReport);
      if (completedPages.length > 0) {
        summary[pdf.file.name] = completedPages.map(p => ({ page: p.pageNumber, report: p.finalReport }));
      }
    });
    if (Object.keys(summary).length > 0) downloadJson(summary, 'cognitive_schematics_summary.json');
    else alert("No completed analysis results to download.");
  }, [pdfs]);

  const selectedPdf = pdfs.find(p => p.id === selectedPdfId) || null;
  const anyPendingFiles = pdfs.some(p => p.status === ProcessStatus.PENDING) || pdfs.some(p => p.pages.some(page => page.status === ProcessStatus.PENDING));
  const allProcessingComplete = !isProcessing && progress.total > 0 && progress.total === progress.completed;

  return (
    <div className="min-h-screen bg-brand-primary flex flex-col p-4 sm:p-6 lg:p-8 font-sans">
      <header className="flex items-center gap-4 mb-6 pb-4 border-b border-brand-accent">
        <LogoIcon className="w-12 h-12 text-brand-light" />
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Cognitive Schematics Forge</h1>
          <p className="text-sm sm:text-base text-brand-light">Multi-Agent Construction Document Analysis</p>
        </div>
      </header>
      
      {(isProcessing || (progress.total > 0 && progress.completed > 0)) && (
          <ProgressBar total={progress.total} completed={progress.completed} currentFile={progress.currentFile} currentPage={progress.currentPage} />
      )}

      <main className="flex-grow grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-brand-secondary rounded-lg shadow-xl p-6 flex flex-col h-full max-h-[calc(100vh-200px)]">
          <div className="flex-shrink-0">
            <h2 className="text-xl font-semibold mb-4 text-white">1. Upload Documents</h2>
            <FileUpload onFilesSelected={handleFilesSelected} isProcessing={isProcessing} />
          </div>
          <div className="flex-grow mt-6 flex flex-col min-h-0">
            <div className="flex justify-between items-center mb-4">
               <h2 className="text-xl font-semibold text-white">2. Processing Queue</h2>
                <div className="flex items-center gap-2">
                    {allProcessingComplete && (<button onClick={handleDownloadAllResults} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white font-semibold rounded-md hover:bg-green-700 transition-colors"><DownloadIcon className="w-5 h-5" /><span>Download All</span></button>)}
                    <button onClick={handleStartProcessing} disabled={isProcessing || !anyPendingFiles} className="px-4 py-2 bg-blue-600 text-white font-semibold rounded-md hover:bg-blue-700 disabled:bg-brand-accent disabled:cursor-not-allowed transition-colors">{isProcessing ? 'Processing...' : 'Start Analysis'}</button>
                </div>
            </div>
            <div className="overflow-y-auto flex-grow border border-brand-accent rounded-lg p-2"><ProcessingQueue pdfs={pdfs} selectedPdfId={selectedPdfId} onSelectPdf={handleSelectPdf} /></div>
          </div>
        </div>
        <div className="bg-brand-secondary rounded-lg shadow-xl p-6 h-full max-h-[calc(100vh-200px)] flex flex-col">
          <h2 className="text-xl font-semibold mb-4 text-white flex-shrink-0">3. Analysis Results</h2>
          <div className="flex-grow overflow-hidden"><ResultDisplay pdf={selectedPdf} selectedPage={selectedPage} onSelectPage={handleSelectPage} /></div>
        </div>
      </main>
    </div>
  );
};

export default App;
