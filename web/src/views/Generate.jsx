import React from 'react';
import { useStudio } from '../App.jsx';
import { FilmStrip } from '@phosphor-icons/react';
import { PageHeader } from '../ui.jsx';
import Wizard from './generate/Wizard.jsx';

export { JobLog } from './generate/JobLog.jsx'; // Jobs.jsx imports it from here

export default function Generate() {
  const { params, newEditVideo } = useStudio();
  // A new set of prefill params (Use a topic, Generate again) starts a fresh wizard; otherwise state stays in memory.
  return (
    <>
      <PageHeader title="Generate" sub="A few quick questions, then the agents write the text, design the image and drop a draft on the board. Have footage of someone talking? Edit it into a short video instead.">
        <button type="button" className="btn" onClick={newEditVideo} data-tip="Upload raw footage: it is transcribed, cut, captioned and rendered as a short vertical video"><FilmStrip size={15} />New edited video</button>
      </PageHeader>
      <Wizard key={JSON.stringify(params)} />
    </>
  );
}
