import { useEffect } from 'react';
import { bgmPlayer } from './audio/bgmPlayer';
import { BoardScene } from './scene/BoardScene';
import { PerfDomHarness } from './scene/perfMonitor';
import { selectPrimaryPlayerIndex, useGameStore } from './store/useGameStore';
import { ActionDock } from './ui/ActionDock';
import { CelebrationOverlay } from './ui/CelebrationOverlay';
import { YourTurnCueOverlay } from './ui/TurnCueOverlay';
import { TurnTimerSoundDriver } from './ui/TurnTimer';
import {
  LocalHandoffModal,
  PortraitOrientationHint,
  RulesModal,
  SetupModal,
  ToastBanner,
  VictoryModal,
} from './ui/Modals';
import { PlayerDetailModal } from './ui/PlayerDetailModal';
import { PlayerDock } from './ui/PlayerDock';
import { TopBar } from './ui/TopBar';

export function App() {
  const primaryPlayerIndex = useGameStore(selectPrimaryPlayerIndex);
  const setBgmPlaying = useGameStore((s) => s.setBgmPlaying);

  useEffect(() => {
    bgmPlayer.armAutoplayUnlock();
    return bgmPlayer.subscribe(setBgmPlaying);
  }, [setBgmPlaying]);

  return (
    <main className="relative w-full h-full overflow-hidden">
      <BoardScene />
      <TopBar primaryPlayerIndex={primaryPlayerIndex} />
      <CelebrationOverlay />
      <YourTurnCueOverlay />
      <TurnTimerSoundDriver />
      <ToastBanner />
      <ActionDock />
      <PlayerDock primaryPlayerIndex={primaryPlayerIndex} />
      <PortraitOrientationHint />
      <LocalHandoffModal />
      <PlayerDetailModal />
      <SetupModal />
      <RulesModal />
      <VictoryModal />
      <PerfDomHarness />
    </main>
  );
}

export default App;
