import { Hand } from 'lucide-react';
import { welcomeMessages } from './welcomeMessages';

const message = welcomeMessages[Math.floor(Math.random() * welcomeMessages.length)] ?? '';

export default function WelcomeMessage() {
  if (!message) return null;
  return (
    <p className="topbar__welcome" aria-label={message}>
      <Hand className="topbar__welcome-hand" size={16} strokeWidth={1.8} aria-hidden="true" />
      {message.split(' ').map((word, index) => (
        <span key={index} aria-hidden="true" style={{ animationDelay: `${150 + index * 110}ms` }}>
          {word}
        </span>
      ))}
    </p>
  );
}
