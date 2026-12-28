import type { ReactNode } from 'react';
import { Badge } from '../components/Badge';
import { Button, SectionHeader } from '../components/ui';

export function OverlayHeader({ exportButton = <Button disabled>Export MP4</Button> }: { exportButton?: ReactNode }) {
  return (
    <SectionHeader
      title="Overlay studio"
      action={
        <>
          <Badge tone="warning">Experimental</Badge>
          {exportButton}
        </>
      }
    />
  );
}
