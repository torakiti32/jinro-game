const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// --- 部屋データ管理 ---
const rooms = {};

// 役職の初期テンプレート
const DEFAULT_ROLES = {
  citizen: { name: '市民', team: '市民', count: 2, desc: '能力なし。議論で人狼を探す。' },
  fortune: { name: '占い師', team: '市民', count: 1, desc: '夜に1人を占い「人狼側/市民側」を判別（妖狐は職名）。' },
  knight: { name: '騎士', team: '市民', count: 1, desc: '夜に1人を護衛（連続護衛は設定可）。' },
  medium: { name: '霊媒師', team: '市民', count: 1, desc: '前日処刑された人の「具体的な役職名」が判明。' },
  dictator: { name: '独裁者', team: '市民', count: 0, desc: '昼に1度だけ議論を打ち切り強制処刑。' },
  nekomata: { name: '猫又', team: '市民', count: 0, desc: '死亡時に他プレイヤーを道連れにする。' },
  trapper: { name: '罠師', team: '市民', count: 0, desc: '夜に仕掛けた罠で襲撃してきた人狼を返り討ちにする。' },
  twins: { name: '共有者', team: '市民', count: 0, desc: '2人ペア。夜にお互いを認知し密談可能。' },
  detective: { name: '探偵', team: '市民', count: 0, desc: '夜に指定した人が誰に能力を使ったか判明。' },
  mayor: { name: '市長', team: '市民', count: 0, desc: '昼の投票権が「2票分」になる。' },
  counselor: { name: 'カウンセラー', team: '市民', count: 0, desc: '夜に狂人・狂信者を「普通の市民」に戻す。' },
  magician: { name: '奇術師', team: '市民', count: 0, desc: '1度だけ人狼の殺す相手を自分の指定先に変更（人狼自身も可）。' },
  gambler: { name: 'ギャンブラー', team: '市民', count: 0, desc: '夜のハイ＆ロー3連勝で、次夜に占いか霊媒が1度使える。' },
  cursed: { name: '呪いの子', team: '市民', count: 0, desc: '市民陣営だが、占い・霊媒で「人狼」と出される。' },
  oldman: { name: '老人', team: '市民', count: 0, desc: 'チャット文字が乱れるが、夜に殺された人の容疑者を3人に絞る。' },
  psychic: { name: '超能力者', team: '市民', count: 0, desc: '1度だけ1人に5文字のダイレクトメッセージを送れる（死者指定可だが届かない）。' },
  
  werewolf: { name: '人狼', team: '人狼', count: 1, desc: '夜に襲撃を行う。人狼チャットで相談可能。' },
  madman: { name: '狂人', team: '人狼', count: 1, desc: '人狼側。指定キーワード10回送信で人狼が判明。' },
  traitor: { name: '裏切り者', team: '人狼', count: 0, desc: '夜の人狼チャットに参加できる狂人。' },
  bigwolf: { name: '大狼', team: '人狼', count: 0, desc: '占われても「市民側」と判定される強い人狼。' },
  cursewolf: { name: '呪狼', team: '人狼', count: 0, desc: '1度だけ襲撃した相手の能力を永久封印。' },
  daywolf: { name: '昼狼', team: '人狼', count: 0, desc: '昼に1度だけ直接殺害できるが全体通知で正体がバレる。' },

  fox: { name: '妖狐', team: '第3', count: 0, desc: '人狼に殺されないが占われるとショック死。生き残れば単独勝利。' },
  lovers: { name: '恋人', team: '第3', count: 0, desc: '2人で最後まで生き残れば勝利。片方が死ぬと後追い。' }
};

// HTMLクライアントを直接返す
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>本格オンライン人狼 (4~15人対応)</title>
  <script src="/socket.io/socket.io.js"></script>
  <style>
    body { font-family: sans-serif; background: #1a1a1a; color: #fff; margin: 0; padding: 15px; }
    .container { max-width: 800px; margin: 0 auto; }
    .card { background: #2a2a2a; border-radius: 8px; padding: 15px; margin-bottom: 15px; }
    button { background: #4a6fa5; color: white; border: none; padding: 8px 15px; border-radius: 4px; cursor: pointer; margin: 2px; }
    button:hover { background: #3b5984; }
    input, select { padding: 8px; border-radius: 4px; border: 1px solid #444; background: #333; color: white; margin: 2px; }
    #chat-box { height: 200px; overflow-y: auto; background: #111; border: 1px solid #333; padding: 10px; border-radius: 4px; }
    .chat-msg { margin-bottom: 5px; word-break: break-all; }
    .sys-msg { color: #ff9d00; }
    .hidden { display: none; }
    .modal { position: fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.8); display:flex; justify-content:center; align-items:center; }
    .modal-content { background:#222; padding:20px; border-radius:8px; max-width:600px; max-height:80vh; overflow-y:auto; }
  </style>
</head>
<body>
  <div class="container">
    <h2>🐺 オンライン人狼</h2>

    <!-- 入室画面 -->
    <div id="room-select" class="card">
      <h3>部屋に参加 / 作成</h3>
      <input type="text" id="player-name" placeholder="プレイヤー名">
      <input type="text" id="room-id" placeholder="部屋コード (例: 1234)">
      <button onclick="joinRoom()">参加 / 作成</button>
    </div>

    <!-- ゲームロビー・メイン画面 -->
    <div id="game-screen" class="card hidden">
      <div>
        <span>部屋: <b id="display-room"></b></span> | 
        <span>名前: <b id="display-name"></b></span> | 
        <button onclick="toggleRoleModal()">📖 全役職・説明一覧</button>
      </div>
      <hr>

      <!-- ホスト設定パネル -->
      <div id="host-panel" class="card hidden">
        <h3>⚙️ ホスト設定</h3>
        <label>人狼襲撃人数: 
          <select id="setting-wolf-kills">
            <option value="1">1夜につき1人固定</option>
            <option value="count">人狼の人数分殺せる</option>
          </select>
        </label><br>
        <label>昼の議論時間: 
          <select id="setting-day-time">
            <option value="60">60秒</option>
            <option value="90" selected>90秒</option>
            <option value="120">120秒</option>
          </select>
        </label><br>
        <h4>🎭 役職人数カスタム (4〜15人合計になるよう調整)</h4>
        <div id="role-settings-list"></div>
        <button onclick="startGame()" style="background:#28a745; margin-top:10px;">🎮 ゲームを開始する</button>
      </div>

      <!-- 状態表示パネル -->
      <div class="card">
        <h3>フェーズ: <span id="phase-display">待機中</span></h3>
        <p id="my-role-display">自分の役職: 未割り当て</p>
        <div id="action-panel"></div>
        <button id="end-discussion-btn" class="hidden" onclick="agreeEndDiscussion()">⏱️ 昼の会議を終了させる（全員同意で即投票）</button>
      </div>

      <!-- チャットパネル -->
      <div class="card">
        <h3>💬 チャット</h3>
        <div id="chat-box"></div>
        <div style="margin-top:10px;">
          <input type="text" id="chat-input" placeholder="メッセージを入力..." style="width:60%;">
          <button onclick="sendChat()">送信</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 役職一覧ポップアップ -->
  <div id="role-modal" class="modal hidden">
    <div class="modal-content">
      <h3>📖 役職・説明一覧</h3>
      <div id="modal-role-list"></div>
      <button onclick="toggleRoleModal()" style="margin-top:15px;">閉じる</button>
    </div>
  </div>

  <script>
    const socket = io();
    let myId = '';
    let isHost = false;
    let allRoles = {};

    socket.on('init-roles', (roles) => {
      allRoles = roles;
      renderRoleSettings();
      renderRoleModal();
    });

    function joinRoom() {
      const name = document.getElementById('player-name').value.trim();
      const room = document.getElementById('room-id').value.trim();
      if(!name || !room) return alert('名前と部屋コードを入力してください');
      
      socket.emit('join-room', { name, room });
    }

    socket.on('room-joined', (data) => {
      myId = socket.id;
      isHost = data.isHost;
      document.getElementById('room-select').classList.add('hidden');
      document.getElementById('game-screen').classList.remove('hidden');
      document.getElementById('display-room').innerText = data.room;
      document.getElementById('display-name').innerText = data.name;

      if(isHost) {
        document.getElementById('host-panel').classList.remove('hidden');
      }
    });

    function renderRoleSettings() {
      const container = document.getElementById('role-settings-list');
      container.innerHTML = '';
      for(let key in allRoles) {
        container.innerHTML += \`
          <div style="display:inline-block; margin:5px; width:200px;">
            \${allRoles[key].name}: 
            <input type="number" id="role-count-\${key}" value="\${allRoles[key].count}" min="0" max="15" style="width:50px;">
          </div>
        \`;
      }
    }

    function renderRoleModal() {
      const container = document.getElementById('modal-role-list');
      container.innerHTML = '';
      for(let key in allRoles) {
        container.innerHTML += \`
          <div style="margin-bottom:10px; border-bottom:1px solid #444; padding-bottom:5px;">
            <b>[\${allRoles[key].team}陣営] \${allRoles[key].name}</b>
            <p style="font-size:0.9em; color:#ccc; margin:3px 0;">\${allRoles[key].desc}</p>
          </div>
        \`;
      }
    }

    function toggleRoleModal() {
      document.getElementById('role-modal').classList.toggle('hidden');
    }

    function startGame() {
      const settings = {
        wolfKills: document.getElementById('setting-wolf-kills').value,
        dayTime: parseInt(document.getElementById('setting-day-time').value),
        roles: {}
      };
      for(let key in allRoles) {
        settings.roles[key] = parseInt(document.getElementById(\`role-count-\${key}\`).value) || 0;
      }
      socket.emit('start-game', settings);
    }

    socket.on('game-started', (data) => {
      document.getElementById('phase-display').innerText = '0日目 夜（準備）';
      document.getElementById('my-role-display').innerText = 'あなたの役職: ' + data.role.name;
    });

    socket.on('update-phase', (data) => {
      document.getElementById('phase-display').innerText = data.phase;
      if(data.phase.includes('昼')) {
        document.getElementById('end-discussion-btn').classList.remove('hidden');
      } else {
        document.getElementById('end-discussion-btn').classList.add('hidden');
      }
    });

    function agreeEndDiscussion() {
      socket.emit('agree-end-discussion');
      alert('会議終了に同意しました（全員が押すと即投票へ進みます）');
    }

    function sendChat() {
      const input = document.getElementById('chat-input');
      const text = input.value.trim();
      if(text) {
        socket.emit('send-chat', text);
        input.value = '';
      }
    }

    socket.on('chat-message', (msg) => {
      const box = document.getElementById('chat-box');
      box.innerHTML += \`<div class="chat-msg \${msg.isSys ? 'sys-msg' : ''}">\${msg.sender}: \${msg.text}</div>\`;
      box.scrollTop = box.scrollHeight;
    });
  </script>
</body>
</html>
  `);
});

// --- Socket.io リアルタイム通信制御 ---
io.on('connection', (socket) => {
  socket.emit('init-roles', DEFAULT_ROLES);

  socket.on('join-room', ({ name, room }) => {
    socket.join(room);
    socket.roomId = room;
    socket.playerName = name;

    if (!rooms[room]) {
      rooms[room] = {
        host: socket.id,
        players: {},
        phase: 'lobby',
        agreeEnd: new Set()
      };
    }

    const isHost = rooms[room].host === socket.id;
    rooms[room].players[socket.id] = { id: socket.id, name, role: null, isAlive: true };

    socket.emit('room-joined', { room, name, isHost });
    io.to(room).emit('chat-message', { sender: 'システム', text: `${name} さんが入室しました。`, isSys: true });
  });

  socket.on('start-game', (settings) => {
    const room = rooms[socket.roomId];
    if (!room || room.host !== socket.id) return;

    // 役職シャッフル配布
    const playerIds = Object.keys(room.players);
    let rolePool = [];
    for (let key in settings.roles) {
      for (let i = 0; i < settings.roles[key]; i++) {
        rolePool.push(key);
      }
    }

    if (rolePool.length < playerIds.length) {
      return socket.emit('chat-message', { sender: 'システム', text: 'エラー: プレイヤー数に対して役職の数が足りません！', isSys: true });
    }

    rolePool.sort(() => Math.random() - 0.5);

    playerIds.forEach((id, idx) => {
      const roleKey = rolePool[idx];
      room.players[id].role = DEFAULT_ROLES[roleKey];
      io.to(id).emit('game-started', { role: DEFAULT_ROLES[roleKey] });
    });

    room.phase = '0日目 夜';
    io.to(socket.roomId).emit('update-phase', { phase: room.phase });
    io.to(socket.roomId).emit('chat-message', { sender: 'システム', text: 'ゲームが開始されました！0日目の夜です。', isSys: true });
  });

  socket.on('agree-end-discussion', () => {
    const room = rooms[socket.roomId];
    if (!room) return;
    room.agreeEnd.add(socket.id);

    const aliveCount = Object.values(room.players).filter(p => p.isAlive).length;
    if (room.agreeEnd.size >= aliveCount) {
      room.agreeEnd.clear();
      room.phase = '昼（投票）';
      io.to(socket.roomId).emit('update-phase', { phase: room.phase });
      io.to(socket.roomId).emit('chat-message', { sender: 'システム', text: '全員の同意が得られたため、議論を終了して投票へ移行します！', isSys: true });
    }
  });

  socket.on('send-chat', (text) => {
    const room = rooms[socket.roomId];
    const player = room?.players[socket.id];
    if (!player) return;

    // 老人の文字乱れ処理（1〜5文字跳び）
    let displayText = text;
    if (player.role?.name === '老人') {
      let garbled = '';
      let step = Math.floor(Math.random() * 5) + 1;
      for (let i = 0; i < text.length; i += step) {
        garbled += text[i];
      }
      displayText = garbled;
    }

    io.to(socket.roomId).emit('chat-message', { sender: player.name, text: displayText, isSys: false });
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`サーバーが起動しました: http://localhost:${PORT}`);
});
