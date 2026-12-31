# Offline Three.js development

Use the `FarmerThreeJSFun` checkout of Web Companion beside an EveSharper checkout on `main`. The Windows launcher uses PowerShell 7, Docker Desktop with Linux containers, Node.js 24, 64-bit Python 3 and the .NET SDK pinned by EveSharper. It looks in `%LOCALAPPDATA%\EveSharper\ThreeJS-Dev` for the portable Node, .NET and Python installations before using PATH. It makes no permanent PATH changes.

## Start a configured checkout

Run these from the Web Companion root in PowerShell.

| Command | What it does |
| --- | --- |
| `.\ThreeJS.cmd up` | Bring up PostgreSQL, the saved world and the bridge, then check the page. Safe to repeat. |
| `.\ThreeJS.cmd login` | Show the local account name and password in this terminal. Keep the output private. |
| `.\ThreeJS.cmd wing` | Add the optional second Operator and its own Ibis to a stopped development world. |
| `.\ThreeJS.cmd login -Wing` | Show the second login in this terminal. Keep the output private. |
| `.\ThreeJS.cmd scout` | Add a third Operator to the stopped test world for fleet travel with a field, bridge and passenger. |
| `.\ThreeJS.cmd login -Scout` | Show the third login privately. |
| `.\ThreeJS.cmd status` | Check the database, loopback listeners, game port and built page. |
| `.\ThreeJS.cmd doctor` | Check the resource folder, generated indexes, export version and game port greeting. |
| `.\ThreeJS.cmd test` | Run the flight, station, industry, transport, clock and offline profile tests. |
| `.\ThreeJS.cmd audit -ClientSource 'D:\SSDSync\EVE-RE\3724492\python'` | Compare menu IDs, shortcuts and RPC names with your local source and assembly. See the [parity review](threejs-evesharper-parity.md). |
| `.\ThreeJS.cmd dev` | Start Vite in this terminal while the bridge runs. Press Ctrl+C to stop Vite. |
| `.\ThreeJS.cmd build` | Type-check and rebuild the served files. Reload the browser when it finishes. |
| `.\ThreeJS.cmd down` | Stop this setup's bridge and request a graceful world shutdown. Shared PostgreSQL stays running. |

Open the [built flight page](http://127.0.0.1:26500/fly) or [Vite flight page](http://127.0.0.1:5173/fly). Choose one page per pilot. Select **Local Pilot**. A new world starts in an Ibis at Amarr VIII – Emperor Family Academy. The first visit builds a local graphics cache and can take longer. After changing bridge or server code, stop the world, rebuild what changed and start it again.

## Check a flight

1. Run `.\ThreeJS.cmd up` and `.\ThreeJS.cmd doctor`. A cold world can take a minute or more to load its static data.
2. Sign in as `local-pilot`. Check that the station shows **Local Pilot** under **Guests** and the current ship under **Hangars**. A fresh world starts with an Ibis. Open **Inventory** and check the ship and item hangars.
3. Choose **Undock**. Wait for the overview to populate and the ship and legacy gauges to appear. Right-click **Amarr VIII – Emperor Family Academy** in the overview and choose **Dock**. The ship may need to approach the station first.
4. Verify that the hangar returns. The test changes the saved pilot's location. If you close the page in space, sign in again and use the same Dock command.

The browser's Network tab should show only 127.0.0.1, including the image service. The bridge reads the world's clock on the same game connection as the pilot's other messages. A missing overview or a dropped connection during undock warrants checking the bridge and world logs together.

## Legacy flight controls

New browser profiles start with the classic round ship HUD. A saved preview choice is preserved. To leave the preview, choose **New Ship HUD (preview)** in its options and confirm the page reload while it is safe to reconnect.

* By default, Selected Item and Overview share the right edge and leave space for the HUD. They adapt when you resize the browser or move the HUD to the top. Move, resize or lock either window to keep your own layout.
* Chat starts at the lower left and moves clear of the round gauges. On a short screen, the system and route panels can temporarily compact. Use their arrows to expand them. Moving, resizing or locking chat takes priority over its default position.
* During a system change, Local clears the previous roster and message history. If the destination room has not arrived yet, the window stays empty while it waits for EveSharper. Corporation chat stays connected.
* Hold **W** for Orbit, **E** for Keep at Range, **Q** for Approach or **A** for Align, then click a target. The command appears beside the gauges as soon as you give the order. Repeating the same orbit, range or approach leaves the caption steady once the ship is following it. Moving the HUD or switching it to the top moves the caption with it. **Ctrl+Space** shows **Ship Stopping** for two seconds and adds a notification to the Log.
* Right-click **Orbit**, **Keep at Range** or **Warp to Within** in Selected Item to enter a default distance in metres. You can do this even when the current target disables the command. Each pilot keeps separate orbit and follow distances for each ship type. A new ship type starts with the pilot’s last choice. Warp distance applies to all of that pilot’s ships. Enter any whole distance from 0 to 100,000 m for warp. The button rounds its label to fit, and the order keeps the exact number of metres.
* Hold the radial menu open over an object and point to **Orbit** or **Keep at Range**. The first part of the wedge uses your default. Move farther out to choose a distance for this order. Module icons brighten when the selected distance is within optimal range plus one falloff. Release to issue the command or press **Esc** to cancel.
* Use **D** with an overview row, Selected Item or the top of the radial menu for **Dock**, **Jump** or **Activate Gate**. An Ansiblex is a jump gate. A missing link, an offline service or an excluded hull keeps Jump unavailable. The local client’s type list determines hull eligibility. EveSharper checks access and charge when you use the gate.
* For an unoccupied ship within 6,550 m, use **Board Ship** in Selected Item or at the top of the radial menu. The command checks the live ship state again before use. An occupied ship, a pilot already in warp or a hull outside boarding range disables it. EveSharper also checks the pilot’s skills, active timers and whether the hull is targeted.
* On your active Mobile Depot, hold the overview row and release on **Open Cargo**. The **More** ring has **Scoop to Cargo Hold** and **Use Fitting Service**. Fitting needs an active depot within 3,000 m and stops during reinforcement. Cargo access and recovery use 2,500 m. Shift-drag a stack between open inventories to choose a quantity.
* Press **Alt+C** to see your deployed cargo bays and public bays on the grid. Click a reachable entry to see its contents or Shift-click for a separate window. You can drag items straight to an entry. Drag the right edge of the tree to see longer names and distances, or the left edge of Search to give the capacity gauge more room.
* Right-click **Holds & Bays** and choose **Track Hold/Bay**. The selected hold controls the bottom-up indicator and the blue percentage in the tooltip. Your choice is saved for this pilot and ship type. Left-click opens the ship’s cargo hold, brings a covered hold forward or closes a visible one. Drag items from a bay onto the HUD button to move them to cargo. Hold Shift as you drop one stack to choose a quantity.
* Click **Holds & Bays** for **Active ship**. Select the ship for cargo, select a bay to see its contents, or Shift-click a bay to open it separately. In the window menu, **Always show full tree** adds the other locations you can reach from Inventory. Search, compact mode and sidebar visibility belong to each window. Boarding another ship updates the tree.
* In **Active ship** or **Inventory**, each shared bay has a fleet icon and a corporation icon. Click one to grant or revoke access for that group. Both windows show the same permissions. While EveSharper processes a change, the four switches wait for its reply.
* To share cargo, enable fleet access on **Fleet Hangar** in the host ship’s inventory. A fleet member within 2,500 m can right-click the host and choose **Open Fleet Hangar**. Select your own cargo, then drag a stack onto the fleet hangar in the tree. To take some back, select the fleet hangar and Shift-drag the stack onto **Holds & Bays**. Ship maintenance access has its own switch.
* To leave your ship with a fleet member, have them enable fleet access to their ship maintenance bay. Move within 2,500 m, right-click their ship, choose **Store Vessel** and confirm. From the capsule, right-click that ship again, select **Open Ship Maintenance Bay** and right-click your stored ship for **Board Ship from Bay**. To launch a ship you own from your active hull, find its maintenance bay under **Holds & Bays**.
* If your ship has a maintenance bay, right-click an unoccupied hull you own in space and choose **Scoop to Ship Maintenance Bay**. Your pilot approaches automatically and requests the transfer inside 2,500 m. Press **Ctrl+Space** to cancel the approach. To put a stored ship back on the grid, right-click it in the bay and choose **Launch Ship from Bay**.
* To assemble a packaged ship in flight, open **Holds & Bays**, choose the active ship’s cargo and right-click **Assemble Ship**. Each selected stack contributes one unit. A single selection lets you name the ship or choose **Later**. Allow room for the larger assembled hull. A strategic cruiser needs a dock.
* In an open wreck or cargo container, right-click an assembled hull and choose **Launch Ship** to put it in space. You stay in your current ship. A wreck or Hangar Container also allows one packaged ship from a stack, except for strategic cruisers. Your safety setting and the server’s loot range still apply.
* On a ship with an integrated scanner, click **Mining Surveyor** beside the capacitor to survey nearby asteroids. Fit and online a Mining Survey Chipset for a detailed scan. Right-click the button for **Open Scan Results Window**, **Open Mining Ledger** or **Disable Mining Survey Overlay**. Click a result to select it. Ctrl-click to lock a rock within targeting range.
* Take control of an Athanor or Tatara with an online Standup Moon Drill I. The drill and the smaller **Extraction Scheduling** button appear beside the capacitor. Hover over the drill for its state and remaining time. Releasing control closes the planner and removes both controls.
* To cancel a pending target lock, open that target’s radial menu and choose **Cancel Locking Attempt** at the bottom. Once the target locks, reopen the wheel to choose **Unlock Target**. A scan result shows a shrinking frame during the attempt and a target icon once the rock is locked.
* Hover over the lower speed arc to see current speed and what a click would set. Click the middle for half speed, the left end or **−** to stop, and the right end or **+** for full speed. **Ctrl+Space** stops the ship. **Ctrl+Alt+Space** sets full speed. **Num +** and **Num −** adjust the current fraction by ten percentage points. In warp, hover to see your speed. The arc cannot change it. The dial confirms a speed change with a brief message. The plus button and shortcut show **Ship Full Speed**. See **Log and Messages** for the speed changes under **Notify**.
* The center capacitor opens the ship menu on right-click. Drag the capacitor to move the HUD sideways. It snaps to center within eight pixels. The saved offset belongs to the current pilot. Moving the HUD also moves the attached fighter tray and the effect bar. If a window covers the rack, move either the window or the dial.
* The HUD options menu has **Always above fullscreen views**. It starts off. Enable it to use the legacy dial, modules or fighters over the star map and Planet Mode. Use **F10** to open or close the map and **Ctrl+F9** to hide or restore the interface. The map and planet tools leave room on the edge where the HUD sits.
* If the browser temporarily loses the space graphics context, the background turns dark and the HUD remains usable. The scene returns after the browser restores the context and the first frame finishes. A requested scene screenshot waits for a complete frame.
* Under HUD options, choose **Enter Moving Mode for Messages**. Drag the general and combat frames separately. Text lines up with the nearest edge when you move a frame near it. Press **Esc** during a drag to cancel that move. Close either frame or select **Exit Moving Mode for Messages** to finish. Each pilot keeps both positions.
* Combat notifications stay visible over the Overview. Outside moving mode you can click the row behind the text. Long messages wrap and push older messages upward.
* While docked, open **Log and Messages** and choose **Combat Settings** → **Messages in Space** to move the same two frames. **Messages in Space Text Alignment** → **Reset Alignment** returns both to their defaults.
* If a weapons timer blocks a dock or jump, wait for its icon to disappear and issue the order again. A normal approach to the station continues automatically.
* After accepting a duel, hover the turquoise engagement dial. The list shows your opponents and how long each engagement has left. Click a pilot for Show Info, right-click for the pilot menu or drag their name into a window that accepts a character.
* To use a booster, right-click a stack in the personal item hangar or active ship’s cargo and choose **Consume**. Each selected stack spends one dose and needs its own free slot. Hover the white dial in space for remaining time, bonuses and any side effects. Click an entry for Show Info. Open **Character Sheet → Augmentations** for a list ordered by slot.
* In Fleet, click or right-click a pilot, or focus their name and press **Shift+F10**. The menu works in both hierarchy and flat list. On a jump-capable ship in space, choose **Jump to Member** when a remote fleet member lights a field.
* To bring another ship through a portal, have the bridge pilot choose **Bridge to Member** from that menu. In a compatible ship, get within 2,500 m of the bridge ship and choose **Jump Through** while the portal is open. Use Selected Item, the ship menu, the radial menu or the Dock/Jump shortcut.
* For a group jump, check **Accept Conduit Jumps** in the fleet actions menu on each passenger. Keep eligible ships within 10 km of the lead ship. On the lead ship choose **Conduit Jump to Member** on the field pilot. The passengers do not issue their own jump orders.
* After the jump, hover the orange timer for reactivation or the blue timer for fatigue and the next cooldown estimate. Move the Fleet window aside if it covers the timers at the top left.
* Use the utility cluster to the left for cargo, camera modes, the tactical overlay, autopilot and scanners. Right-click cargo to change the tracked hold. Right-click the orbit camera to change automatic tracking.
* Press the scanner and drag toward an action, or click it and choose an icon. The top action is Moon Probe and Analysis, the right is directional scan, the bottom is the system map and the left is probe scan.
* In space, **Alt+D** toggles the directional scanner and **Alt+P** toggles the probe scanner. Both open in the Solar System Map by default. Probes go above D-scan. Drag the left edge or the divider between panels to resize them. **Open in Window** and **Dock in Solar System Map** move one scanner at a time. **F9** closes or restores the map with its panels. Each pilot keeps their own layout.
* For D-scan, click **Scan** or press **V**. Hold **V** and click a map marker or space bracket to scan in that direction. Click inside D-scan before using **1** through **8** to choose a filter. **1** follows the active Overview tab. Changing filters reuses the current results. Drag a column divider to resize it or double-click it to fit its contents.
* For probes, fit a launcher and load suitable probes. **B** runs the palette's primary action, **Launch** or **Analyze**. Use **1** to toggle anomalies and **2** through **6** for the five standard filters. If both panels are open, click inside Probe Scanner to return the number keys to it. **Recover Active Probes** requires idle probes at least 2 km from your ship. You can recover a stationary launch before analyzing. If you are moving, check that all probes clear 2 km or analyze to send them to their destinations.
* Drag a center arrow to move the whole probe formation on one axis. Hold **Shift** to move a single probe. Hold **Ctrl** to spread the formation or **Alt** to change scan range. Double-click a handle to center on its destination. Double-click empty space to switch between top and side views. During a drag, right-click or press **Esc** to cancel. Click **Analyze** to send your new positions to the server.
* Right-click a probe marker, its row in the overlap list, or a probe’s range to set **Scan Range** or **Recover Probe** for one probe. If two ranges overlap, the one with the nearer center wins. Use the list to choose a specific probe.
* To scan a ship, fit a **Ship Scanner** or **Cargo Scanner**, lock the target, and activate the fitted module in its rack. Drag the result window by its title bar. Double-click the title to minimize it and use its Neocom icon to restore it.
* In **Cargo Scan Results**, click a stack to see its estimated value. **Ctrl-click** toggles a stack and **Shift-click** selects a range. With no selection, the estimate covers the full reading. Blueprint copies add no value. Use the information button to inspect a type or right-click for more actions.
* Open the small menu at the lower right of the gauges. Choose **Display Sensor Overlay** to show the compass around the HUD. The same menu controls hit points, zoom buttons and empty slots.
* Hover over the compass rim or click it to open the filters. Toggle several categories in one visit. The compass ticks and space markers follow those choices for this pilot. **Ctrl+O** or **ON** switches the in-space markers on or off while keeping the compass and its filters. Press **Esc** to close the panel.
* Click a site marker or a row in an overlapping group while holding **A** to align, **S** to warp at your preferred distance, or **C** to start or stop camera tracking. Double-click also aligns. With the directional scanner open, hold **V** and click to scan toward that site.
* Right-click for the site menu or hold the radial menu button to choose a warp distance. **Ignore Result** affects the Probe Scanner. The compass filters hide a whole category on the HUD.
* When markers overlap, keep the pointer over a row to follow its distance. Compact rows display it beside the name. The wider layout has a separate distance column. Click a row to select an object or hold the action menu button for its wheel.
* To leave a ship safely in space, stop it, right-click your ship or press **Esc**, then choose **Log Off Safely**. **Log Off** returns to character selection. **Quit** signs out of the local account. Use **Abort** to stay in flight. A new movement order can interrupt the countdown. If EveSharper refuses the request, the message lists what you need to change.
* In a system that affects your ship, hover or focus the icon next to the gauges. Its tooltip lists bonuses in green and penalties in red. **HUD Aligned to Top** puts the icons below the gauges. Press **Escape** to dismiss the tooltip.
* When multiple jammers land, each gets its own countdown ring on the **Jammed** icon. Hover to see the sources and counts. When you operate the jammers, look under the locked target for a separate countdown on each successful module.
* Hover over **Breacher Pods** to see active and pending hits. The targeted ship sees the attacking pilots, damage per second against its maximum hit points, and a ring counting down to the last expiry. The attacker sees each target on the grid and the pod’s maximum damage per second.
* Drag a fitted module to another slot to move its shortcut. During the drag, you can choose any of the 24 shortcut positions. Matching weapons pulse. Drop one onto another to group them or **Shift-drag** a grouped weapon to an empty position to split one off. **Esc** cancels the drag. **Shift-click** an overloadable module to toggle heat. Module and overload locks are separate settings.
* Drag a module button to a chat draft, the Regional Market’s **Quickbar**, **Compare** or a new inventory filter to reference its item. A loaded weapon links the ammunition. When it’s empty, the link points to the fitted weapon. If the market covers your rack, drag the window’s bottom edge up first.
* Click **Group All Weapons** to link matching guns or **Ungroup All Weapons** to separate them. Each action has its own two-second wait in simulation time. **Lock Modules in Place** locks this button too.
* To fit hardware in space, get within range of an active fitting service such as your Mobile Depot. Choose **Display Empty Slots** in HUD options to see actual fitting vacancies. A grouped weapon occupies one physical slot per gun. Drag the module from the ship’s cargo onto the matching empty slot. When dragging several items, the first selected row in display order determines what the empty slot tries to fit. Fitting a module clears it from the selection. Moving it back does not select it again.
* Click a targeted module first to bring up the targeting cursor. Pick an object to lock it, click the module again to cancel that order, or right-click empty space to dismiss the cursor. A failed or canceled lock releases the modules waiting for that object. Locking it again takes a new activation.
* With **Auto-Repeat Off**, **Ctrl-click** a repeatable module to keep it cycling for this activation. Click again to stop. For a targeted module, lock and select the target before the Ctrl-click. Picking the target afterward uses the saved repeat setting.
* Use the small strip above a module to overheat it. **Ctrl+1**, **Ctrl+2** and **Ctrl+3** toggle the low, medium and high racks. **Lock Overload State** keeps the current state visible and blocks changes through the buttons and shortcuts. Unlock it before trying to turn off heat.
* During an active cycle, the strip blinks until the ship applies a heat change. To cancel a pending start, click the strip or **Shift-click** the slot again. Rack orders can leave some slots blinking while idle modules change immediately.
* For an in-space repair, carry Nanite Repair Paste in cargo. Stop overheating, deactivate the damaged module and wait for the current cycle to finish. Right-click the module and choose **Repair**. The number in brackets is the paste required. The white glow and shrinking red arc show progress. **Cancel Repair** keeps the work already done. The arc follows simulation time. Leave the module idle for one more simulation second after the arc fills so the repair can finish. Restarting a canceled repair uses the remaining damage to calculate its duration and paste cost.
* Heat can damage a neighboring module, even a passive one. If paste is scarce, right-click the module you want to repair first. **Repair All Modules** gives it priority and reports how many repairs started, how many lacked paste and how many failed. Each accepted module has its own timer. At 100% damage the module goes offline. Use the station **Repair Shop**, then put the repaired module back online. A linked group needs every gun online.
* On linked weapons the damage arc follows the most damaged gun. If a gun burns out, firing and the shared heat strip are disabled. The high rack button and **Ctrl+3** can still change heat on surviving guns. **Repair** addresses the group, and **Cancel Repair** stops the repairs still running in that group. The legacy HUD counts the group button as repairing when a linked gun is under repair. You may see **Cancel All Repairs** even if only one gun has a timer. It stops each running repair once. While firing, hover over the grouped button to trace the line to its target. You can click the button or heat strip through the line.
* Hover over a module for its shortcut, ammunition and attributes. The panel opens after 700 ms by default. Move to the next slot to get a shorter delay, or turn off **Display Module Tooltips** in HUD options.
* Hover over the small safety light above the left side of the round HUD to see which actions it blocks. Click the light to open **Safety Settings**. Lowering safety requires **Confirm**. Press **Esc** to cancel a pending choice and again to close. Clicking outside also closes the panel. Raising safety takes one click. The panel follows the light when you align the HUD to the top.
* In 1.0 starter space, **Safety Locked** keeps the green setting active. Click **security rules** in the panel to highlight starter systems on the local star map.
* On the round HUD, a red or yellow rim marks a criminal or suspect action blocked by your current safety level. Check the bottom of the weapon tooltip after locking a target. A new duel or change of target updates the warning while you hover. Launchers use the loaded charge. Remote assistance follows the recipient’s flags.
* If your safety level allows the shot, a weapon aimed at a peaceful NPC may still ask for confirmation. **Enter** chooses **No**. Choosing **Yes** applies to that target until it leaves the grid. The rack checks that the target is still locked before firing.
* A solid sweep follows the active module’s cycle in simulation time. Click to stop and the red glow marks the cycle still being completed. A reload drains in the other direction. A dashed ring shows the remaining reactivation delay after the module stops. Hover for the time in minutes and seconds. If you reconnect during a delay, an early activation attempt can restore that ring from EveSharper’s reply.
* Hover over the outer arcs for shield, armor and structure, the inner strip for low, medium and high heat, or the center for capacitor.
* In the HUD options choose **Configure Ship Health Alert Settings**. Each checkbox previews the alert as you turn it on. Move the sliders to choose how much shield, armor, hull, capacitor or free cargo space is left when the warning sounds. The cargo alert starts off and always watches the main hold. A warning sounds once and rearms after recovery. The gauge can keep flashing as you take damage. Drag the title bar to save the window’s position for the current pilot.
* If a ship loss puts you in a capsule, **Capsule Ejected** flashes in red for two seconds on the side of the gauges facing open space. A confirmed **Eject** leaves the ship alongside you without that warning. To board it again, approach the empty hull and choose **Board Ship**.
* Drag charges from cargo or the Ammo Hold onto a weapon. **Shift-drag** asks for the quantity. For more than one stack, the smallest stacks are used first. Select a single stack and choose **Load Charges** in its menu to supply compatible modules. The button's reload sweep and the tooltip use the game's reload timer. The quantity prompt closes if you leave the ship or the launcher is removed.
* Press **Ctrl+R** to reload all eligible weapons from the current ship’s cargo. A linked pair needs one order. The icon blinks and the ring drains for the time shown in the load notice. Pressing the shortcut again skips weapons already reloading. Independent guns check which stacks remain after each load. There is no need to open Inventory first.
* Right-click a loaded weapon to unload. A flag cruiser uses its Ammo Hold, a structure uses the owning corporation’s Ammo Hold, and other ships unload to cargo. The weapon menu draws matching ammunition from cargo. To use the ship’s separate Ammo Hold, drag from it or use **Load Charges**.
* When operating an Astrahus, the release arrow replaces the speed arc. Structure weapons use the same shortcuts as the ship rack. Ship navigation is unavailable from that seat. Selected deployed fighters keep their own orders.

### Fighter controls on the round HUD

* On a carrier, click the blue button to the right of the speed gauge to switch between modules and squadrons. In station, the separate bay and launch tube panel remains available.
* Click an empty tube to choose a stack or drag a stack from the open fighter bay. Right-click a tube for individual launch, recall, a return orbit or a stop. The three buttons beside the tray launch all, open the fighter bay and recall all. If EveSharper supplies a duration, a ring fills around the portrait and the seconds count down beneath it. Wait for **Ready** to launch again.
* Click a squadron to select it. **Ctrl-click** changes one selection and **Shift-click** selects a range. Click the capacitor to return navigation to the ship. **Ctrl-click** it to include or exclude the ship alongside selected fighters.
* To move one squadron toward another, select the first, then hold **W** and click the second to orbit it. A command click leaves the selection and the start of the next Shift range intact. Right-click an on-grid squadron for **Approach**, **Orbit**, **Keep at Range**, **Look at**, **Track** and targeting. **Return and Orbit** in the same menu sends that squadron back to the carrier.
* **Shift+Alt+R** brings all deployed fighters into a 1,500 m orbit around their controller. **Shift+R** recalls all fighters to their tubes. Both shortcuts also order your drones home. They work with the fighter tray hidden.
* Hover over a squadron portrait for the surviving count, each attack’s DPS and range, targeting range, scan resolution and signature radius. In space the card also shows speed, distance and damage to the last surviving fighter. An unconfirmed fitting leaves the weapon and sensor rows out.
* Hover over a fighter ability to see its shortcut, target and remaining charges. Red and yellow rims flag criminal and suspect actions blocked by your current safety setting. The warning updates when the target or engagement changes.
* An ability icon pulses while the squadron waits for a start order. Green means active and red means stopping. The dashed ring and seconds show the cooldown. A spent attack still needs a confirmed charge before it becomes available.
* Icons beside a deployed squadron show incoming effects on that squadron. Hover to see up to six sources and their module counts. Right-click for the full list and open an attacker’s ship commands.
* Use the ability icons or **F1** through **F3**. A second press can end an active cycle even if the cooldown has started. **Shift-click** an icon to act on matching selected squadrons. Targeted attacks still require the correct lock and safety level.
* For abilities that use charges, the number on the icon updates when EveSharper confirms a rearm. Right-click the squadron and use **Refresh** if the count could not be confirmed.
* Drag the small handle to place the tray separately and keep the ship rack visible. Click the handle to attach it again. Right-click the blue button to reset the detached position.
* Use **Abandon Fighter** only if you intend to release the squadron. Cancel keeps control. To retrieve an abandoned squadron, right-click its overview row and choose **Scoop to Fighter Bay**, cargo or the fleet hangar if available. EveSharper checks range, capacity and control.

## Survey a moon

1. Fit an online Survey Probe Launcher and load a survey probe. Put spares in cargo to test auto-reload.
2. In space, use the scanner button on the legacy HUD and choose the moon at the top of the menu. The default window is 360 × 420. Drag the divider or focus it and use the arrow keys.
3. Warp near a moon, align to it, wait for your ship to turn and activate the launcher. No target lock is required. The probe travels along the ship's heading. The destination comes from its initial velocity and the first global body along that path.
4. The clock begins at launch. You can close the window or travel within the system. Leaving the system or docking ends tracking of unfinished probes. Completed surveys remain available for this pilot session.
5. Open a moon to inspect quantities and use **Copy to Clipboard** for tab-separated results. The export includes full ore fractions, type IDs, system IDs, parent planet IDs and moon IDs. Deleting a scan asks for confirmation.

## Run a manual moon extraction

1. Dock at a powered refinery near a moon mining beacon. Check the core, fuel and service slot in **Holds & Bays** and **Fitting**. The hull must finish coming online before you can activate the drill.
2. Take control. Click the stopped drill or the smaller scheduling button. Choose the chunk's ready time in UTC, review projected ore and choose whether to **Add to Calendar**, then select **Start Extraction**. The orange marker shows the estimated fuel expiry. **Start Extraction** checks the fuel bay again. If the selected date exceeds the supply, choose **No** to keep editing.
3. The main button stays inactive while the chunk is moving. The smaller button still opens the schedule. A Station Manager in the owning corporation can stop a pull before it is ready. When the corporation calendar confirms the entry, the planner shows **Event scheduled**. Stopping the drill cancels that entry.
4. When the tooltip says **Ready to Fire**, click the drill once. The window's **Fire Laser** button issues the same order. Watch the green progress ring during the 30-second cycle. The drill returns to stopped when the server clears the extraction.
5. If you take over while a laser is firing, the dial resumes the remaining cycle. In the last five seconds the chunk disappears. A new controller may see **Checking extraction** briefly until the server clears the schedule. Both controls wait for a chunk held by this refinery before offering another shot.

## Board a FLEX structure

1. Fly within 6,550 m of an online Ansiblex, Pharolux, Tenebrex or Metenox. Your pilot needs the right to take control.
2. Choose **Board Structure** in Selected Item or under **More** on the radial menu. Boarding from a ship leaves it unpiloted on the grid. Read the warning before accepting.
3. Click the lower arrow on the round HUD to **Board Previous Ship**. The ship must still be nearby and available. To board a different empty ship, select it and choose **Board Ship**.
4. To leave in a capsule, right-click the capacitor and choose **Eject**. When you boarded from a capsule, the lower arrow also returns you to that capsule.

## Check a portrait

* Before creating a new pilot, choose **Customize appearance**. Pick the clothing, camera, lighting and backdrop. F1 through F4 select the four shot slots. **Use portrait** returns to the identity form. The new pilot is created only when the form is confirmed.
* If you skip the studio at creation, select the pilot on the roster. Pick a body type, take a photo and choose **Save appearance**. Select the pilot again to enter. Returning to the roster before saving leaves the pilot available to finish later.
* For an existing pilot, dock and open **Character Recustomization** in Station Services. Use the Camera, Hair, Face and Clothing panels. **Save appearance** or **Save portrait** commits the settings. **Publish portrait** sends the rendered JPEG. Use it to retry a failed image upload without creating a second pilot.
* For a full resculpt, right-click a Pilot's Body Resculpt Certificate in the item hangar and choose **Activate Resculpt Certificate**. Confirmation consumes one certificate. Open **Sculpt** in Character Recustomization to edit the current model. **Change body type** starts a fresh model with the same bloodline. Review the portrait before **Save resculpt**. Backing out leaves the active resculpt available.
* Reopen the editor to check the saved model and camera. Check the local chat image and the sidebar after publishing. All images come from the local resources and EveSharper’s loopback image service.

## Test identity

`init` grants the local account EveSharper’s in-game Operator role. This is a personal test world. Leave the operator account and its Windows-protected credential on this machine. The grant does not change Windows permissions.

For a three-pilot test run `.\ThreeJS.cmd scout` while the world is stopped. This adds `local-scout` and **Local Scout** in Amarr. Use a separate browser profile for each pilot. The three login files are stored under the local Windows account and reused when creating a replacement development world.

For two-pilot tests, close the flight pages, run `.\ThreeJS.cmd down`, then `.\ThreeJS.cmd wing` and `.\ThreeJS.cmd up`. This provisions `local-wing` with **Local Wing** in Amarr. Open two independent browser profiles to keep the accounts' cookies and the pilots' sessions separate. Both should connect only to the local companion. The second credential lives in `_local\threejs\wing-login.xml` beside `login.xml` in EveSharper. After replacing a disposable world, run `wing` after `init` to reuse it.

On a fresh world, enter `/setallskills` in the local command input for each test pilot. Use `/giveisk 10000000` to fund a new wallet. Use `/create 34317 1` for a Confessor, then assemble and board it in station. The grant and create commands add funds and items each time. These changes persist in the save and are separate from normal sign-in.

When an upstream baseline refuses an old world, stop the world and check which PostgreSQL database belongs to its `player.store`. Keep the credential separate. Only recreate a disposable world after confirming the reset. The Docker volume may contain other worlds.

## Prepare a new checkout

1. Keep the repos side by side, or set `EVESHARPER_ROOT` to the EveSharper directory. Start Docker Desktop. Run `.\ThreeJS.cmd prepare` while the world is stopped. This uses the locked npm dependencies, builds the web app and compiles EveSharper. Package restore and Git synchronization are separate from gameplay.
2. Follow the server checkout's static data instructions for client build **3724492**. The launcher expects the extracted JSONL export **3720952** in `EveSharper/_local/sde/eve-online-static-data-3720952-jsonl/` and the matching server cache in `EveSharper/_local/cached-static-3724492/static.evescache`. The two different revision numbers are intentional.
3. In the web checkout, create the ignored `.env` below. Use local paths. The resource directory contains `tq/start.ini` and `ResFiles`, and the Python source directory contains `eve/client/script`. `EVE_LOCAL_PYTHON` is optional when the launcher finds Python. Use forward slashes in paths.
4. Run `.\ThreeJS.cmd assets` once to generate the graphics, overview, space menu, inventory, asteroid and audio indexes. Allow several GB of disk space. On-demand 3D resources use the same ignored cache. The built-in data readers use the install's local table loaders. The game executable stays closed.
5. Run `.\ThreeJS.cmd init` once, then `.\ThreeJS.cmd up`. Initialization refuses to overwrite the development world. The credential in `EveSharper/_local/threejs/login.xml` is protected for the Windows user who ran initialization.

```dotenv
EVE_LOCAL_FLIGHT=1
EVE_LOCAL_RESOURCES="D:/path/to/install"
EVE_LOCAL_CODE="D:/path/to/3724492/python"
```

To build the server cache from an existing local archive, run the following in the EveSharper checkout after compiling. Substitute the same resource directory as above and use a new output location if preserving an old cache.

```powershell
$archive = '_local/sde/eve-online-static-data-3720952-jsonl.zip'
$folder = '_local/sde/eve-online-static-data-3720952-jsonl'
$cache = '_local/cached-static-3724492/static.evescache'
New-Item -ItemType Directory -Force -Path $folder, (Split-Path $cache)
tar.exe -xf $archive -C $folder
dotnet run --no-build --project src/EveSharper.Tools -- build-static-cache $archive 'D:/path/to/install' $cache
```

## Local boundaries and diagnostics

- Use only `127.0.0.1`. The bridge signs in on TCP 26000, uses XMPP on 5222, reads local images on 26001 and carries the world's own login grant on HTTP/2 port 26003. The server also reserves 26002 and 26004. PostgreSQL uses 55432. Local transport is plaintext and intended for this machine only.
- The profile ignores legacy backend and endpoint overrides, disables icon downloads and plugin startup, and sends a Content Security Policy for the local page. It does not modify the Windows firewall or the original install. Never start the game executable for this workflow.
- The bridge uses the public JSONL export for names, map and inventory lookups. It needs no legacy emulator, REST token or access to the gameplay database. The server handles account and pilot state.
- Keep `.env`, `data/local-flight/`, `_local/client-assets/`, the server's `_local/` and any resource files private. Inspect `EveSharper/_local/threejs/{web,world}.log` and the corresponding `.err.log` files if startup fails. The world store and Docker volume belong together. Do not reset the volume to troubleshoot a login.
