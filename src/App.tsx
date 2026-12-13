import { useEffect } from 'react';
import { bgmPlayer } from './audio/bgmPlayer';
import { BoardScene } from './scene/BoardScene';
import { PerfDomHarness } from './scene/perfMonitor';
import { selectPrimaryPlayerIndex, useGameStore } from './store/useGameStore';
import { ActionDock } from './ui/ActionDock';
import { CelebrationOverlay } from './ui/CelebrationOverlay';
import { InviteOverlay } from './ui/InviteOverlay';
import { MainHall } from './ui/MainHall';
import {
  LocalHandoffModal,
  PortraitOrientationHint,
  RulesModal,
  SetupModal,
  ToastBanner,
  VictoryModal,
} from './ui/Modals';
import { OnlineUsersPopover } from './ui/OnlineUsersPopover';
import { PlayerDetailModal } from './ui/PlayerDetailModal';
import { PlayerDock } from './ui/PlayerDock';
import { TopBar } from './ui/TopBar';
import { YourTurnCueOverlay } from './ui/TurnCueOverlay';
import { TurnTimerSoundDriver } from './ui/TurnTimer';

export function App() {
  const appScreen = useGameStore((s) => s.appScreen);
  const primaryPlayerIndex = useGameStore(selectPrimaryPlayerIndex);
  const setBgmPlaying = useGameStore((s) => s.setBgmPlaying);
  const initPresence = useGameStore((s) => s.initPresence);

  useEffect(() => {
    initPresence();
    bgmPlayer.armAutoplayUnlock();
    return bgmPlayer.subscribe(setBgmPlaying);
  }, [initPresence, setBgmPlaying]);

  const isPlaying = appScreen === 'playing';

  return (
    <main className="relative w-full h-full overflow-hidden">
      <div
        className={`w-full h-full ${isPlaying ? '' : 'pointer-events-none'}`}
      >
        <BoardScene />
      </div>

      {isPlaying ? (
        <>
          <TopBar primaryPlayerIndex={primaryPlayerIndex} />
          <CelebrationOverlay />
          <YourTurnCueOverlay />
          <ActionDock />
          <PlayerDock primaryPlayerIndex={primaryPlayerIndex} />
          <PortraitOrientationHint />
          <LocalHandoffModal />
          <PlayerDetailModal />
          <VictoryModal />
        </>
      ) : (
        <MainHall />
      )}

      <TurnTimerSoundDriver />
      <OnlineUsersPopover />
      <InviteOverlay />
      <ToastBanner />
      <SetupModal />
      <RulesModal />
      <PerfDomHarness />
    </main>
  );
}

export default App;
