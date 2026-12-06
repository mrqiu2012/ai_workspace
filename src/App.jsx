import React from 'react';
import { App as Prototype } from './Workbench';
import {ManagedGameAdmin} from './GameAdmin';
import { LocalWorkbench } from './LocalWorkbench';

export function App() {
  const installed = document.querySelector('meta[name="workbench-local"]');
  const game=installed&&location.pathname.match(/^\/game-admin\/([a-f0-9]{24})$/);
  if(game)return <ManagedGameAdmin id={game[1]}/>;
  return installed ? <LocalWorkbench/> : <Prototype/>;
}
