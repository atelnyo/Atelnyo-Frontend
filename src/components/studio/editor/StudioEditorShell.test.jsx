// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import StudioEditorShell from './StudioEditorShell';

describe('StudioEditorShell', () => {
  it('fires Publish even while a save is in flight', () => {
    // The debounced autosave keeps ``saveState`` at "saving" for a moment. The
    // toolbar used to swallow the click then, so a seller pressed Publish and
    // the product stayed a draft with no feedback at all.
    const onPublish = vi.fn();
    const onSave = vi.fn();

    render(
      <StudioEditorShell
        title="Product Editor"
        icon="fa-cube"
        lang="en"
        saveState="saving"
        onSave={onSave}
        onPublish={onPublish}
        editor={<div>editor</div>}
        properties={<div>properties</div>}
      />,
    );

    const buttons = screen.getAllByRole('button', { name: /Publish/i });
    expect(buttons.length).toBeGreaterThan(0);
    fireEvent.click(buttons[0]);

    expect(onPublish).toHaveBeenCalledTimes(1);
  });
});
