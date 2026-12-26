import React, { memo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Upload, X } from 'lucide-react';
import { useDropzone } from 'react-dropzone';
import './file-upload.css';

type UploadEntry = {
  src: string;
  name: string;
  file: File;
  job?: { status: string };
  error?: string;
};

type Props = {
  files: UploadEntry[];
  selected?: UploadEntry;
  disabled: boolean;
  statuses: Record<string, string>;
  onChange: (files: File[]) => void;
  onSelect: (item: UploadEntry) => void;
  onRemove: (item: UploadEntry) => void;
};

const mainVariant = {
  initial: { x: 0, y: 0, opacity: 1 },
  animate: { x: 20, y: -20, opacity: .9 },
};
const secondaryVariant = { initial: { opacity: 0 }, animate: { opacity: 1 } };
const spring = { type: 'spring', stiffness: 300, damping: 20 } as const;

export const GridPattern = memo(function GridPattern() {
  return <div aria-hidden="true" className="upload-grid">
    {Array.from({ length: 41 * 11 }, (_, i) => <span key={i} />)}
  </div>;
});

// Keep one queue: the workbench owns the files, object URLs and processing status.
export function FileUpload({ files, selected, disabled, statuses, onChange, onSelect, onRemove }: Props) {
  const [focused, setFocused] = useState(false);
  const reduced = useReducedMotion();
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    noClick: true, noKeyboard: true, multiple: true, disabled,
    preventDropOnDocument: false, noDragEventsBubbling: true,
    onDrop: onChange,
  });
  const hasFiles = files.length > 0;
  const active = isDragActive || focused;
  return <div {...getRootProps({ className: 'file-upload', role: 'group', 'aria-label': '上传图片' })}>
    <input {...getInputProps({ id: 'file', accept: 'image/png,image/jpeg,image/webp' })} />
    <motion.div className="upload-inner relative w-full overflow-hidden rounded-lg"
      initial="initial" animate={active ? 'animate' : 'initial'} whileHover="animate">
      <div className="upload-mask"><GridPattern /></div>
      <button type="button" id="home-drop" className="upload-hit" disabled={disabled} onClick={open}
        onFocus={e => setFocused(e.currentTarget.matches(':focus-visible'))} onBlur={() => setFocused(false)}
        aria-labelledby="upload-title" aria-describedby="upload-prompt home-formats" />
      <div className="upload-copy relative text-center pointer-events-none">
        <strong id="upload-title" className="block font-bold">{hasFiles ? '继续添加图片' : '上传图片'}</strong>
        <p id="upload-prompt" className="mt-[8px] font-normal">{isDragActive ? '松开即可添加图片' : '拖放图片到这里，或点击上传'}</p>
        <span id="home-formats" className="sr-only">JPG、PNG、WebP，每张不超过 12 MB</span>
      </div>
      <div className="upload-stack relative w-full mx-auto">
        {!hasFiles && <div className="upload-placeholder">
          <motion.div aria-hidden="true" variants={secondaryVariant} className="upload-outline" />
          <motion.div layoutId="file-upload" variants={reduced ? undefined : mainVariant}
            transition={reduced ? { duration: 0 } : spring} className="upload-tile">
            {isDragActive && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }}>松开上传</motion.span>}
            <Upload size={16} aria-hidden="true" />
          </motion.div>
        </div>}
        <div id="queue" hidden={!hasFiles} aria-label="图片队列">
          {files.map((entry, index) => {
            const status = entry.error ? 'failed' : entry.job?.status;
            const file = entry.file;
            const removable = !disabled && status !== 'queued' && status !== 'processing';
            return <motion.div className="file-card" data-status={status || ''} key={entry.src}
              layoutId={index === 0 ? 'file-upload' : `file-upload-${index}`}
              transition={reduced ? { duration: 0 } : spring}>
              <button type="button" data-select={index} disabled={disabled} aria-pressed={selected === entry}
                title={entry.name} onClick={() => onSelect(entry)}>
                <motion.span className="file-summary" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <span className="truncate text-neutral-700">{entry.name}</span>
                  <span className="file-size">{(file.size / 1048576).toFixed(2)} MB</span>
                </motion.span>
                <motion.span className="file-meta" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <span>{file.type}</span>
                  <span>修改于 {new Date(file.lastModified).toLocaleDateString('zh-CN')}</span>
                  {status && <span>{statuses[status]}</span>}
                </motion.span>
              </button>
              {removable && <button type="button" data-remove={index} aria-label={`移出队列：${entry.name}`}
                title="移出队列" onClick={() => onRemove(entry)}><X size={16} /></button>}
            </motion.div>;
          })}
        </div>
      </div>
    </motion.div>
  </div>;
}
