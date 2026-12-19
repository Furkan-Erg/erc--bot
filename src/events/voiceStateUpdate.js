const musicManager = require('../music/musicManager');

module.exports = {
  name: 'voiceStateUpdate',
  execute(oldState, newState) {
    const guild = newState.guild ?? oldState.guild;
    // Bot elle başka kanala taşınırsa kayıtlı kanal eskide kalıyor, !play "Bot şu an <eski kanal>'da" deyip reddediyordu.
    const state = musicManager.getState(guild.id);
    if (state && newState.channel && newState.id === guild.members.me?.id) state.voiceChannel = newState.channel;
    musicManager.checkEmptyChannel(guild);
  },
};
