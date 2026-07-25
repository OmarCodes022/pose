import { render } from '@testing-library/react-native';
import { View } from 'react-native';
import { MessageGlyph, SearchGlyph, SmsGlyph, WhatsAppGlyph } from './Glyphs';

describe('Glyphs', () => {
  it('render without crashing', async () => {
    const { toJSON } = await render(
      <View>
        <WhatsAppGlyph />
        <SmsGlyph />
        <SearchGlyph />
        <MessageGlyph />
      </View>,
    );
    expect(toJSON()).not.toBeNull();
  });
});
