
import React from 'react';
import { ProcessedPdf, ProcessStatus, ProcessingPhase } from '../types';
import { CheckCircleIcon, ClockIcon, DocumentIcon, ExclamationTriangleIcon, ProcessingIcon, SkipIcon } from './Icons';

interface ProcessingQueueProps {
  pdfs: ProcessedPdf[];
  selectedPdfId: string | null;
  onSelectPdf: (id: string) => void;
}

const getAggregateStatus = (pdf: ProcessedPdf): { status: ProcessStatus, text: string } => {
    if (pdf.status === ProcessStatus.ERROR) return { status: ProcessStatus.ERROR, text: 'Failed' };
    if (pdf.status === ProcessStatus.INITIALIZING) return { status: ProcessStatus.INITIALIZING, text: 'Initializing...' };
    if (!pdf.pages || pdf.pages.length === 0) return { status: pdf.status, text: 'Pending' };

    const totalPages = pdf.pages.length;
    const completed = pdf.pages.filter(p => p.status === ProcessStatus.COMPLETED || p.status === ProcessStatus.SKIPPED).length;
    const errored = pdf.pages.filter(p => p.status === ProcessStatus.ERROR).length;
    
    if (errored > 0) return { status: ProcessStatus.ERROR, text: `${errored} page(s) failed` };
    if (completed === totalPages) return { status: ProcessStatus.COMPLETED, text: 'Completed' };
    
    const processingPage = pdf.pages.find(p => p.status === ProcessStatus.PROCESSING);
    if(processingPage) {
        const phaseText = {
            [ProcessingPhase.QUEUED]: 'Queued',
            [ProcessingPhase.PLANNING]: 'Planning...',
            [ProcessingPhase.EXECUTING]: 'Executing...',
            [ProcessingPhase.SYNTHESIZING]: 'Synthesizing...',
            [ProcessingPhase.DONE]: 'Finishing...',
        }[processingPage.phase];
        return { status: ProcessStatus.PROCESSING, text: `${phaseText} (${completed}/${totalPages})` };
    }

    return { status: ProcessStatus.PENDING, text: `Pending (${completed}/${totalPages})` };
};

const StatusIndicator: React.FC<{ status: ProcessStatus }> = ({ status }) => {
  switch (status) {
    case ProcessStatus.PENDING: return <ClockIcon className="w-5 h-5 text-yellow-400" title="Pending" />;
    case ProcessStatus.INITIALIZING:
    case ProcessStatus.PROCESSING: return <ProcessingIcon className="w-5 h-5 text-blue-400 animate-spin" title="Processing" />;
    case ProcessStatus.COMPLETED: return <CheckCircleIcon className="w-5 h-5 text-green-400" title="Completed" />;
    case ProcessStatus.SKIPPED: return <SkipIcon className="w-5 h-5 text-gray-500" title="Skipped" />;
    case ProcessStatus.ERROR: return <ExclamationTriangleIcon className="w-5 h-5 text-red-400" title="Error" />;
    default: return null;
  }
};

const ProcessingQueueItem: React.FC<{ pdf: ProcessedPdf; isSelected: boolean; onSelect: (id: string) => void;}> = React.memo(({ pdf, isSelected, onSelect }) => {
  const { status, text } = getAggregateStatus(pdf);
  
  return (
    <li>
      <button
        onClick={() => onSelect(pdf.id)}
        className={`w-full flex items-center gap-3 p-3 rounded-md text-left transition-colors duration-200 ${
          isSelected ? 'bg-blue-600/50' : 'bg-brand-accent/50 hover:bg-brand-accent'
        }`}
      >
        <div className="flex-shrink-0"><StatusIndicator status={status} /></div>
        <div className="flex-grow flex flex-col min-w-0">
          <span className="truncate text-sm text-white" title={pdf.file.name}>{pdf.file.name}</span>
          <span className="text-xs text-brand-light">{text}</span>
        </div>
      </button>
    </li>
  );
});


const ProcessingQueue: React.FC<ProcessingQueueProps> = ({ pdfs, selectedPdfId, onSelectPdf }) => {
  if (pdfs.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-brand-light">
        <DocumentIcon className="w-16 h-16 mb-4 opacity-50" />
        <p>No documents uploaded yet.</p>
        <p className="text-sm text-center">Use the button above to select PDF files for analysis.</p>
      </div>
    );
  }

  return (
    <ul className="space-y-2">
      {pdfs.map((pdf) => (
        <ProcessingQueueItem key={pdf.id} pdf={pdf} isSelected={selectedPdfId === pdf.id} onSelect={onSelectPdf} />
      ))}
    </ul>
  );
};

export default React.memo(ProcessingQueue);
