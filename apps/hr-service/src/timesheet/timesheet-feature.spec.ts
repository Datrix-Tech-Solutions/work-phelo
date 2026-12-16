import { readdirSync } from 'fs';
import { join } from 'path';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { FEATURE_KEY, FeatureGuard } from '../auth/guards/feature.guard';

describe('Time Sheet feature gate', () => {
  const files = readdirSync(__dirname).filter((f) =>
    f.endsWith('.controller.ts'),
  );

  it.each(files)('%s is closed without the Time Sheet feature', (file) => {
    const exported = Object.values(
      jest.requireActual<Record<string, object>>(join(__dirname, file)),
    );
    expect(exported).toHaveLength(1);
    const [controller] = exported;

    expect(Reflect.getMetadata(FEATURE_KEY, controller)).toEqual({
      module: 'hr',
      feature: 'timesheet',
    });
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toContain(
      FeatureGuard,
    );
  });
});
