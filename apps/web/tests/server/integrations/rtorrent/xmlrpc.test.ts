import { describe, expect, it } from 'vitest';
import { decodeResponse, encodeCall, XmlRpcFault } from '@/server/integrations/rtorrent/xmlrpc';

describe('xmlrpc codec', () => {
  it('encodes strings, ints, booleans, base64, arrays and structs', () => {
    const xml = encodeCall('load.raw_start', [
      '',
      Buffer.from('abc'),
      'd.custom1.set=bookkeeprr-manga',
      7,
      true,
      ['x'],
      { k: 'v' },
    ]);
    expect(xml).toContain('<methodName>load.raw_start</methodName>');
    expect(xml).toContain('<base64>YWJj</base64>');
    expect(xml).toContain('<i4>7</i4>');
    expect(xml).toContain('<boolean>1</boolean>');
    expect(xml).toContain('<string>d.custom1.set=bookkeeprr-manga</string>');
    expect(xml).toContain(
      '<struct><member><name>k</name><value><string>v</string></value></member></struct>',
    );
  });

  it('escapes XML special characters in strings', () => {
    expect(encodeCall('m', ['a<b&c'])).toContain('<string>a&lt;b&amp;c</string>');
  });

  it('encodes large ints as i8 and non-integers as double', () => {
    const xml = encodeCall('m', [5000000000, 1.5]);
    expect(xml).toContain('<i8>5000000000</i8>');
    expect(xml).toContain('<double>1.5</double>');
  });

  it('decodes nested arrays of mixed scalars (d.multicall2 shape)', () => {
    const xml = `<?xml version="1.0"?><methodResponse><params><param><value><array><data>
    <value><array><data><value><string>ABCDEF</string></value><value><i8>1048576</i8></value><value><i4>0</i4></value></data></array></value>
  </data></array></value></param></params></methodResponse>`;
    expect(decodeResponse(xml)).toEqual([['ABCDEF', 1048576, 0]]);
  });

  it('treats an untyped <value> as a string', () => {
    expect(
      decodeResponse(
        '<methodResponse><params><param><value>0.9.8</value></param></params></methodResponse>',
      ),
    ).toBe('0.9.8');
  });

  it('decodes booleans, base64, doubles and structs', () => {
    const xml = `<methodResponse><params><param><value><struct>
      <member><name>b</name><value><boolean>1</boolean></value></member>
      <member><name>d</name><value><double>0.5</double></value></member>
      <member><name>x</name><value><base64>YWJj</base64></value></member>
    </struct></value></param></params></methodResponse>`;
    const out = decodeResponse(xml) as Record<string, unknown>;
    expect(out.b).toBe(true);
    expect(out.d).toBe(0.5);
    expect((out.x as Buffer).toString()).toBe('abc');
  });

  it('throws XmlRpcFault with code and string', () => {
    const xml = `<methodResponse><fault><value><struct>
    <member><name>faultCode</name><value><i4>-506</i4></value></member>
    <member><name>faultString</name><value><string>Method 'x' not defined</string></value></member>
  </struct></value></fault></methodResponse>`;
    expect(() => decodeResponse(xml)).toThrow(XmlRpcFault);
    try {
      decodeResponse(xml);
    } catch (e) {
      expect((e as XmlRpcFault).code).toBe(-506);
      expect((e as XmlRpcFault).faultString).toBe("Method 'x' not defined");
    }
  });

  it('rejects malformed XML', () => {
    expect(() => decodeResponse('<html>nginx 502</html>')).toThrow('xmlrpc: malformed response');
  });

  it('decodes XML entities in strings', () => {
    const xml =
      '<methodResponse><params><param><value><string>A &amp; B &lt;1&gt;</string></value></param></params></methodResponse>';
    expect(decodeResponse(xml)).toBe('A & B <1>');
  });

  it('rejects an empty integer', () => {
    const xml =
      '<methodResponse><params><param><value><i4></i4></value></param></params></methodResponse>';
    expect(() => decodeResponse(xml)).toThrow('xmlrpc: malformed response');
  });
});
