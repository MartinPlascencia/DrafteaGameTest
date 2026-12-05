import Game from './Game';
import startupTimings from './utils/StartupTimings';

startupTimings.mark('js-running');

const game = new Game();
game.initializeGame(window.innerWidth, window.innerHeight);

window.addEventListener('resize', () => {
    game.resize(window.innerWidth, window.innerHeight);
});