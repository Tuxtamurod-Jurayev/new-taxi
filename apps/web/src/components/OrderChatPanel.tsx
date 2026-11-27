import { useEffect, useState } from 'react';
import { Socket } from 'socket.io-client';
import { apiFetch } from '../lib/api';
import { MIcon } from './MIcon';

interface OrderChatPanelProps {
  orderId: string;
  currentUserId: string;
  socket: Socket | null;
  chatEnabled?: boolean;
  callEnabled?: boolean;
}

export function OrderChatPanel({
  orderId,
  currentUserId,
  socket,
  chatEnabled = true,
  callEnabled = true,
}: OrderChatPanelProps) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<any[]>([]);
  const [text, setText] = useState('');
  const [callStatus, setCallStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !chatEnabled) return;
    apiFetch(`/api/orders/${orderId}/chat`)
      .then((res) => setMessages(res))
      .catch(() => {});
  }, [orderId, open, chatEnabled]);

  useEffect(() => {
    if (!socket) return;
    socket.emit('join:order', orderId);
    const onMsg = (msg: any) => {
      if (msg.order_id === orderId) {
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      }
    };
    const onCall = (payload: any) => {
      if (payload.orderId === orderId && payload.callerId !== currentUserId) {
        setCallStatus(`Kiruvchi qo‘ng‘iroq (${payload.maskedNumber})`);
      }
    };
    socket.on('chat:message', onMsg);
    socket.on('call:incoming', onCall);
    return () => {
      socket.off('chat:message', onMsg);
      socket.off('call:incoming', onCall);
    };
  }, [socket, orderId, currentUserId]);

  async function sendMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const msg = await apiFetch(`/api/orders/${orderId}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message: text }),
    });
    setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
    setText('');
  }

  async function handleCall() {
    const res = await apiFetch(`/api/orders/${orderId}/call`, { method: 'POST' });
    setCallStatus(`Ulanmoqda: ${res.maskedNumber} (raqam yashirilgan)`);
    setTimeout(() => setCallStatus(null), 5000);
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {chatEnabled && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            className="py-2 rounded-lg bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MIcon name="chat" className="text-[16px]" />
            Xabar yuborish
          </button>
        )}
        {callEnabled && (
          <button
            type="button"
            onClick={handleCall}
            className="py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <MIcon name="call" className="text-[16px]" />
            Qo‘ng‘iroq qilish
          </button>
        )}
      </div>

      {callStatus && (
        <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-1.5">
          <MIcon name="phone_in_talk" className="text-[15px] animate-pulse" />
          {callStatus}
        </div>
      )}

      {open && chatEnabled && (
        <div className="border border-slate-200 rounded-lg bg-white p-2.5 space-y-2">
          <div className="max-h-36 overflow-y-auto space-y-1.5 text-xs">
            {messages.length === 0 ? (
              <div className="text-slate-400 text-center py-2">Hali xabarlar yo‘q</div>
            ) : (
              messages.map((m) => {
                const mine = m.sender_id === currentUserId;
                return (
                  <div
                    key={m.id}
                    className={`p-2 rounded max-w-[85%] ${
                      mine
                        ? 'ml-auto bg-blue-600 text-white'
                        : 'bg-slate-100 text-slate-800'
                    }`}
                  >
                    <div className="text-[10px] opacity-75">{m.first_name}</div>
                    <div>{m.message}</div>
                  </div>
                );
              })
            )}
          </div>
          <form onSubmit={sendMessage} className="flex gap-1.5">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Xabar yozing..."
              className="flex-1 px-2.5 py-1.5 rounded bg-slate-50 border border-slate-200 text-xs outline-none"
            />
            <button className="px-3 py-1.5 rounded bg-blue-600 text-white text-xs font-medium cursor-pointer">
              <MIcon name="send" className="text-[15px]" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
