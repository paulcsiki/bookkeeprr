import { Link2 } from 'lucide-react-native';
import { Card, TextField } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';

/** "Server address": the public URL AI agents and links use (blank = detect it). */
export function ServerAddressCard({
  value,
  onChange,
  effective,
  error,
}: {
  value: string;
  onChange: (v: string) => void;
  /** The address the server uses today (saved, or detected from the proxy). */
  effective: string | null;
  error: string | null;
}) {
  const t = useTokens();
  return (
    <Card
      testID="auth-address-card"
      title="Server address"
      desc="The address AI agents use to reach bookkeeprr. Leave empty to detect it from your reverse proxy."
      action={<Link2 size={16} color={t.textMuted} />}
    >
      <TextField
        testID="public-url"
        label="Public URL"
        value={value}
        onChangeText={onChange}
        keyboardType="url"
        autoCapitalize="none"
        placeholder="https://books.example.com"
        mono
        {...(error ? { error } : effective ? { helper: `Detected: ${effective}` } : {})}
      />
    </Card>
  );
}
