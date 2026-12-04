import Game from './Game';

const game = new Game();
game.initializeGame(window.innerWidth, window.innerHeight);

window.addEventListener('resize', () => {
    game.resize(window.innerWidth, window.innerHeight);
});