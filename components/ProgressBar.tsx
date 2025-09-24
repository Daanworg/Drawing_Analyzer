
import React from 'react';

interface ProgressBarProps {
  total: number;
  completed: number;
  currentFile: string;
  currentPage: number;
}

const ProgressBar: React.FC<ProgressBarProps> = ({ total, completed, currentFile, currentPage }) => {
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  const getStatusText = () => {
    if (completed === total && total > 0) return `Analysis complete for all ${total} pages.`;
    if (currentFile && currentPage > 0) return `Processing: ${currentFile} (page ${currentPage})...`;
    if (currentFile) return `Initializing: ${currentFile}...`;
    return "Preparing for analysis...";
  }

  return (
    <div className="my-4 px-2 animate-fade-in">
      <div className="flex justify-between items-center mb-1 text-sm text-brand-light font-medium">
        <span className="truncate pr-4">{getStatusText()}</span>
        <span className="flex-shrink-0">{completed} / {total} Pages ({percentage}%)</span>
      </div>
      <div className="w-full bg-brand-accent rounded-full h-2.5 overflow-hidden">
        <div 
          className="bg-blue-500 h-2.5 rounded-full transition-all duration-500 ease-out" 
          style={{ width: `${percentage}%` }}
        ></div>
      </div>
    </div>
  );
};

export default ProgressBar;
