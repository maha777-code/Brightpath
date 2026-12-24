import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AIToolSurface } from '@/components/tools/AIToolSurface';
import { TOOL_WIZARD_CONTENT, TOOL_WIZARD_FRAME } from '@/components/tools/toolTheme';
import { TokenCostNotice } from '@/components/billing/TokenCostNotice';
import { FIXED_TOKEN_COSTS } from '@brightpath/shared';

export function AIToolHeader({
  toolName,
  description,
  onClose,
  children,
  className = TOOL_WIZARD_FRAME,
  contentClassName = TOOL_WIZARD_CONTENT,
  defaultExpanded = false,
}: {
  toolName: string;
  description?: string;
  category?: string;
  onClose?: () => void;
  children?: ReactNode;
  className?: string;
  contentClassName?: string;
  defaultExpanded?: boolean;
}) {
  const navigate = useNavigate();
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

  useEffect(() => {
    if (!isExpanded) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [isExpanded]);

  const handleClose = () => {
    if (isExpanded) setIsExpanded(false);
    if (onClose) {
      onClose();
      return;
    }
    if (window.history.length > 1) {
      navigate(-1);
      return;
    }
    navigate('/teacher/tools');
  };

  if (children == null) return null;

  const surface = (
    <AIToolSurface
      title={toolName}
      description={description}
      expanded={isExpanded}
      onToggleExpand={() => setIsExpanded((value) => !value)}
      onClose={handleClose}
      contentClassName={contentClassName}
    >
      <div className="px-4 pt-3 sm:px-6">
        <TokenCostNotice
          cost={
            /song/i.test(toolName)
              ? FIXED_TOKEN_COSTS.song_lyrics
              : /podcast/i.test(toolName)
                ? FIXED_TOKEN_COSTS.podcast_audio
                : /video/i.test(toolName)
                  ? FIXED_TOKEN_COSTS.lesson_video
                  : undefined
          }
          jobLabel={/song/i.test(toolName) ? 'Song lyrics' : /podcast/i.test(toolName) ? 'Podcast audio' : /video/i.test(toolName) ? 'Video' : undefined}
        />
      </div>
      {children}
    </AIToolSurface>
  );

  if (isExpanded) {
    return createPortal(
      <div className="fixed inset-0 z-[80] flex bg-slate-950/80 p-3 backdrop-blur-md md:p-4">{surface}</div>,
      document.body,
    );
  }

  return <div className={className}>{surface}</div>;
}
