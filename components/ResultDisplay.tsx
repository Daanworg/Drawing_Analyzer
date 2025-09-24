
import React, { useState } from 'react';
import { ProcessedPdf, ProcessedPage, ProcessStatus, SelectedPage, ProcessingPhase, AgentResult } from '../types';
import { BrainIcon, CheckCircleIcon, ClockIcon, ExclamationTriangleIcon, GroupIcon, MagnifyingGlassIcon, ProcessingIcon, SkipIcon, DocumentIcon } from './Icons';

type Tab = 'plan' | 'execution' | 'report' | 'images';

const ResultDisplay: React.FC<{
  pdf: ProcessedPdf | null;
  selectedPage: SelectedPage | null;
  onSelectPage: (pageNumber: number) => void;
}> = ({ pdf, selectedPage, onSelectPage }) => {
  if (!pdf) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-brand-light text-center">
        <MagnifyingGlassIcon className="w-20 h-20 mb-4 opacity-50" />
        <h3 className="text-lg font-semibold">No Document Selected</h3>
        <p className="max-w-xs">Select a document from the queue to view its pages and analysis results here.</p>
      </div>
    );
  }

  const pageToDisplay = pdf.pages.find(p => p.pageNumber === selectedPage?.pageNumber);

  return (
    <div className="h-full flex flex-col">
        <div className="flex-shrink-0 mb-4">
             <h3 className="text-lg font-semibold truncate text-white" title={pdf.file.name}>{pdf.file.name}</h3>
             <div className="mt-2 border-t border-brand-accent pt-2">
                <p className="text-sm text-brand-light mb-2">Pages:</p>
                <div className="flex flex-wrap gap-2">
                    {pdf.pages.map(page => <PageButton key={page.pageNumber} page={page} isSelected={selectedPage?.pageNumber === page.pageNumber} onSelect={onSelectPage} />)}
                </div>
             </div>
        </div>
        <div className="flex-grow overflow-hidden">
            {pageToDisplay ? <PageResult page={pageToDisplay} /> : <PageSelectionPrompt />}
        </div>
    </div>
  );
};

const PageButton: React.FC<{ page: ProcessedPage; isSelected: boolean; onSelect: (pageNumber: number) => void }> = ({ page, isSelected, onSelect }) => {
    const StatusIndicator = () => {
      switch (page.status) {
        case ProcessStatus.PENDING: return <ClockIcon className="w-4 h-4 text-yellow-400/70" title="Pending" />;
        case ProcessStatus.PROCESSING: return <ProcessingIcon className="w-4 h-4 text-blue-400/70 animate-spin" title="Processing" />;
        case ProcessStatus.COMPLETED: return <CheckCircleIcon className="w-4 h-4 text-green-400/70" title="Completed" />;
        case ProcessStatus.SKIPPED: return <SkipIcon className="w-4 h-4 text-gray-400/70" title="Skipped" />;
        case ProcessStatus.ERROR: return <ExclamationTriangleIcon className="w-4 h-4 text-red-400/70" title="Error" />;
        default: return null;
      }
    };
    return (
      <button 
        onClick={() => onSelect(page.pageNumber)}
        className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
            isSelected ? 'bg-blue-600 text-white' : 'bg-brand-accent text-brand-text hover:bg-brand-light'
        }`}
      >
        <StatusIndicator />
        Page {page.pageNumber}
      </button>
    );
};

const PageResult: React.FC<{ page: ProcessedPage }> = ({ page }) => {
    const [activeTab, setActiveTab] = useState<Tab>('report');

    if(page.status === ProcessStatus.SKIPPED) return <PageSkipped />;
    if(page.status === ProcessStatus.PENDING || page.status === ProcessStatus.INITIALIZING) return <PagePending/>
    if(page.status === ProcessStatus.ERROR) return <PageError error={page.error} />

    const TabButton: React.FC<{ tab: Tab, icon: React.ReactNode, label: string, disabled?: boolean }> = ({ tab, icon, label, disabled }) => (
        <button
            onClick={() => !disabled && setActiveTab(tab)}
            disabled={disabled}
            className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold border-b-2 transition-colors ${
                activeTab === tab 
                ? 'border-blue-500 text-white' 
                : 'border-transparent text-brand-light hover:text-white hover:border-brand-accent'
            } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
            {icon} {label}
        </button>
    );

    return (
        <div className="h-full flex flex-col">
            <div className="flex-shrink-0 border-b border-brand-accent flex items-center">
                <TabButton tab="plan" icon={<BrainIcon className="w-5 h-5"/>} label="Plan" disabled={!page.workOrder} />
                <TabButton tab="execution" icon={<GroupIcon className="w-5 h-5"/>} label="Execution" disabled={page.phase < ProcessingPhase.EXECUTING} />
                <TabButton tab="report" icon={<DocumentIcon className="w-5 h-5"/>} label="Final Report" disabled={!page.finalReport} />
                <TabButton tab="images" icon={<MagnifyingGlassIcon className="w-5 h-5"/>} label="Images" disabled={!page.lowResImage} />
            </div>
            <div className="flex-grow overflow-y-auto bg-brand-primary/50 rounded-b-lg p-4">
                {activeTab === 'plan' && page.workOrder && <PlanView workOrder={page.workOrder}/>}
                {activeTab === 'execution' && <ExecutionView agents={page.agentResults} />}
                {activeTab === 'report' && page.finalReport && <ReportView report={page.finalReport} />}
                {activeTab === 'images' && <ImageView lowRes={page.lowResImage} slices={page.highResSlices} />}
            </div>
        </div>
    );
};

const JsonViewer: React.FC<{ data: any, title: string }> = ({ data, title }) => (
    <div>
        <h4 className="text-brand-light font-semibold mb-2">{title}</h4>
        <pre className="bg-gray-900 text-xs p-3 rounded-md overflow-x-auto text-green-300">
            <code>{JSON.stringify(data, null, 2)}</code>
        </pre>
    </div>
);

const PlanView: React.FC<{ workOrder: ProcessedPage['workOrder'] }> = ({ workOrder }) => (
    <div className="space-y-4 animate-fade-in">
        <JsonViewer data={workOrder?.plan} title="Dispatcher Plan" />
        <div>
            <h4 className="text-brand-light font-semibold mb-2">Execution Agents</h4>
            <ul className="list-disc list-inside bg-gray-900 p-3 rounded-md text-sm">
                {(workOrder?.execution_agents || []).map(agent => <li key={agent}>{agent}</li>)}
            </ul>
        </div>
    </div>
);

const ExecutionView: React.FC<{ agents: AgentResult[] }> = ({ agents }) => (
    <div className="space-y-3 animate-fade-in">
        {agents.map(agent => (
             <details key={agent.agent} className="bg-brand-secondary/50 p-3 rounded-lg">
                <summary className="font-semibold text-white cursor-pointer flex items-center gap-3">
                   <AgentStatusIndicator status={agent.status} /> {agent.agent}
                </summary>
                <div className="mt-3 pt-3 border-t border-brand-accent">
                    {agent.status === ProcessStatus.COMPLETED && <JsonViewer data={agent.result} title="Agent Output" />}
                    {agent.status === ProcessStatus.ERROR && <p className="text-red-400 font-mono text-xs">{agent.error}</p>}
                    {agent.status === ProcessStatus.PENDING && <p className="text-yellow-400 text-xs">Waiting to be executed...</p>}
                    {agent.status === ProcessStatus.PROCESSING && <p className="text-blue-400 text-xs">Currently executing...</p>}
                </div>
            </details>
        ))}
    </div>
);

const AgentStatusIndicator: React.FC<{ status: ProcessStatus }> = ({ status }) => {
    switch (status) {
        case ProcessStatus.PENDING: return <ClockIcon className="w-5 h-5 text-yellow-400" />;
        case ProcessStatus.PROCESSING: return <ProcessingIcon className="w-5 h-5 text-blue-400 animate-spin" />;
        case ProcessStatus.COMPLETED: return <CheckCircleIcon className="w-5 h-5 text-green-400" />;
        case ProcessStatus.ERROR: return <ExclamationTriangleIcon className="w-5 h-5 text-red-400" />;
        default: return null;
    }
};

const ReportView: React.FC<{ report: any }> = ({ report }) => (
    <div className="animate-fade-in"><JsonViewer data={report} title="Chief Engineer's Final Report" /></div>
);

const ImageView: React.FC<{ lowRes?: string, slices?: string[] }> = ({ lowRes, slices }) => (
    <div className="animate-fade-in space-y-6">
        <div>
            <h4 className="text-brand-light font-semibold mb-2">Low-Resolution (for Dispatcher)</h4>
            <img src={lowRes} alt="Low resolution overview" className="rounded-md border-2 border-brand-accent max-w-sm"/>
        </div>
         <div>
            <h4 className="text-brand-light font-semibold mb-2">High-Resolution Slices (for Specialists)</h4>
            <div className="grid grid-cols-2 gap-2 bg-black/20 p-2 rounded-md">
                {slices?.map((slice, index) => <img key={index} src={slice} alt={`Slice ${index + 1}`} className="rounded-sm object-contain" />)}
            </div>
        </div>
    </div>
);

const PageSelectionPrompt = () => (
    <div className="flex flex-col items-center justify-center h-full text-brand-light text-center">
        <h3 className="text-lg font-semibold">Select a page</h3>
        <p className="max-w-xs">Select a page from the list above to view its multi-agent analysis.</p>
    </div>
);

const PageSkipped = () => (
    <div className="flex flex-col items-center justify-center h-full text-brand-light p-4">
        <SkipIcon className="w-12 h-12 mx-auto mb-4 opacity-60" />
        <h3 className="font-semibold">Analysis Skipped</h3>
        <p className="text-sm">This page was skipped because it contains minimal or non-schematic content.</p>
    </div>
);

const PagePending = () => (
     <div className="flex flex-col items-center justify-center h-full text-brand-light p-4">
        <ClockIcon className="w-12 h-12 mx-auto mb-4 opacity-60" />
        <h3 className="font-semibold">Analysis Pending</h3>
        <p className="text-sm">This page is waiting in the queue to be processed.</p>
    </div>
)

const PageError: React.FC<{ error?: string }> = ({ error }) => (
    <div className="text-center text-red-400 p-4">
        <ExclamationTriangleIcon className="w-12 h-12 mx-auto mb-4" />
        <h3 className="font-semibold">Analysis Failed</h3>
        <p className="text-sm font-mono bg-red-900/50 p-2 rounded-md mt-2 max-w-full overflow-x-auto">{error || 'An unknown error occurred.'}</p>
    </div>
);


export default ResultDisplay;
