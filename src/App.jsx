import React from 'react';
import { App as Prototype } from './Workbench';
import { LocalWorkbench } from './LocalWorkbench';

export function App() {
  const installed = document.querySelector('meta[name="workbench-local"]');
  return installed ? <LocalWorkbench/> : <Prototype/>;
}
