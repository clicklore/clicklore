import type { AnnotateOptions } from './options';
import { unplugin } from './unplugin';

// The Vite config only needs the plugin's public metadata. Keep unplugin's optional
// bundler declarations out of this entry point.
interface VitePlugin {
  name: string;
  enforce?: 'pre' | 'post';
}

export const clickloreAnnotate: (options?: AnnotateOptions) => VitePlugin = unplugin.vite;
export default clickloreAnnotate;
