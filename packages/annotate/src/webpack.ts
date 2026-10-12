import type { UnpluginInstance } from 'unplugin';
import type { AnnotateOptions } from './options';
import { unplugin } from './unplugin';

export const clickloreAnnotate: UnpluginInstance<AnnotateOptions | undefined, false>['webpack'] =
  unplugin.webpack;
export default clickloreAnnotate;
