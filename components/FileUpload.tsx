
import React, { useRef } from 'react';
import { UploadIcon } from './Icons';

interface FileUploadProps {
  onFilesSelected: (files: File[]) => void;
  isProcessing: boolean;
}

const FileUpload: React.FC<FileUploadProps> = ({ onFilesSelected, isProcessing }) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) {
      onFilesSelected(Array.from(event.target.files));
      event.target.value = '';
    }
  };

  const handleButtonClick = () => {
    fileInputRef.current?.click();
  };

  return (
    <div>
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        multiple
        accept="application/pdf"
        className="hidden"
        disabled={isProcessing}
      />
      <button
        onClick={handleButtonClick}
        disabled={isProcessing}
        className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-brand-accent text-white font-semibold rounded-md hover:bg-brand-light disabled:bg-gray-600 disabled:cursor-not-allowed transition-all duration-200"
      >
        <UploadIcon className="w-6 h-6" />
        <span>Select PDFs</span>
      </button>
      <p className="text-xs text-center mt-2 text-gray-400">Supports PDF format.</p>
    </div>
  );
};

export default FileUpload;
