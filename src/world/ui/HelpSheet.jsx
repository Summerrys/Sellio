import React from 'react';
import { Lock } from 'lucide-react';
import { Sheet, CloseButton } from './Sheet';
import { HeroPortrait } from './HeroSheet';

function Switch({ checked, onChange, label }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="pw-switch" onClick={() => onChange(!checked)} />;
}

// How to play, plus the few settings a player may want.
export function HelpSheet({ open, onClose, touch, themeChoice, onTheme, sound, onSound, saver, onSaver, follow, onFollow, startIn = 'world', onStartIn, signedIn, dailyCap = null, visitReward = 2, hero, mockup = null }) {
  return (
    <Sheet open={open} labelId="pw-help-title">
      <div className="pw-head">
        <h2 id="pw-help-title">How Sellio World works</h2>
        <CloseButton onClick={onClose} />
      </div>
      <div className="pw-scroll">
        {mockup}
        <dl className="pw-howto">
          <div><dt>Walk</dt><dd>{touch ? 'Push the stick with your left thumb. Or tap the ground, a shop or a coin and your hero goes there.' : 'W A S D or the arrow keys; hold Shift to stroll. Or click the ground, a shop or a coin and your hero goes there.'}</dd></div>
          <div><dt>Look around</dt><dd>{touch ? 'Drag anywhere to look all the way round, even while you walk. Pinch to zoom.' : 'Hold the mouse button and drag to look all the way round, even while you walk. Scroll to zoom.'} The round arrow{touch ? '' : ' (or Q)'} looks straight ahead again.</dd></div>
          <div><dt>Visit shops</dt><dd>Walk up to a stall or a storefront and use the big button{touch ? '' : ' (or E)'} to see what they sell, then step inside their real Sellio storefront. Units marked “Open for lease!” are waiting for their first shop.</dd></div>
          <div><dt>Browse</dt><dd>{touch ? 'Pull up the small window at the bottom' : 'Use the small window at the side'} to search and see everything for sale. “Take me there” walks your hero to the shop.</dd></div>
          <div><dt>Hop</dt><dd>Step onto a pink Sellio Hop pad, or tap the map, to jump between districts.</dd></div>
          <div><dt>Collect coins</dt><dd>{signedIn ? 'Walk over coins to pick them up. New coins arrive every day, and a yellow arrow at your feet points to the nearest one.' : 'Sign in, then walk over coins to pick them up. New coins arrive every day.'}</dd></div>
          <div><dt>Earn more</dt><dd>Your first visit to a shop each day pays {visitReward} coins (up to 5 shops a day). The daily reward and missions pay too.{dailyCap ? ` Altogether you can earn ${dailyCap} coins a day.` : ''}</dd></div>
          <div><dt>Style your stall</dt><dd>Free shop owners spend coins on signboards, lights and decor. Try an item on before you unlock it. The best items unlock as more buyers pay for your orders.</dd></div>
        </dl>
        <h3 className="pw-label">Settings</h3>
        <div className="pw-settings">
          {hero && (
            <div className="pw-setting">
              <HeroPortrait hero={hero} size={44} />
              <div style={{ flex: 1 }}><strong>{hero.name}, your hero</strong><small>Chosen for good. Hairstyles, outfits and accessories are coming.</small></div>
              <span className="pw-locked" aria-hidden="true"><Lock size={15} /></span>
            </div>
          )}
          <div className="pw-setting">
            <div><strong>Open Sellio in</strong><small>The game, or the list of everything for sale.</small></div>
            <div className="pw-seg" role="group" aria-label="Open Sellio in">
              {[['world', 'World'], ['list', 'List']].map(([k, l]) => <button key={k} type="button" aria-pressed={startIn === k} onClick={() => onStartIn(k)}>{l}</button>)}
            </div>
          </div>
          <div className="pw-setting">
            <div><strong>Turn the view with me</strong><small>The view swings round behind your hero as you walk.</small></div>
            <Switch checked={follow} onChange={onFollow} label="Turn the view with me" />
          </div>
          <div className="pw-setting">
            <div><strong>Time of day</strong><small>Auto follows your clock: evening from 6:30pm.</small></div>
            <div className="pw-seg" role="group" aria-label="Time of day">
              {[['auto', 'Auto'], ['day', 'Day'], ['dusk', 'Evening']].map(([k, l]) => (
                <button key={k} type="button" aria-pressed={themeChoice === k} onClick={() => onTheme(k)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="pw-setting">
            <div><strong>Sound effects</strong><small>Coin chimes and unlock fanfares.</small></div>
            <Switch checked={sound} onChange={onSound} label="Sound effects" />
          </div>
          <div className="pw-setting">
            <div><strong>Battery saver</strong><small>Lower resolution, no shadows, 30 frames a second.</small></div>
            <Switch checked={saver} onChange={onSaver} label="Battery saver" />
          </div>
        </div>
        <p className="pw-note">Every coin is counted by Sellio's server, so your balance is the same on every device you sign in on.</p>
      </div>
    </Sheet>
  );
}
