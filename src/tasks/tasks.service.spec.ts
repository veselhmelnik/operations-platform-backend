import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';

import { TasksService } from './tasks.service';
import { PrismaService } from 'src/prisma/prisma.service';
import { ActivityService } from 'src/activity/activity.service';

describe('TasksService', () => {
  let service: TasksService;

  const prismaMock = {
    project: {
      findFirst: jest.fn(),
    },
    task: {
      findMany: jest.fn(),
    },
  };

  const activityServiceMock = {
    create: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TasksService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
        {
          provide: ActivityService,
          useValue: activityServiceMock,
        },
      ],
    }).compile();

    service = module.get<TasksService>(TasksService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should return all tasks from project', async () => {
    prismaMock.project.findFirst.mockResolvedValue({
      id: 'project-1',
    });

    prismaMock.task.findMany.mockResolvedValue([
      {
        id: 'task-1',
        title: 'First task',
      },
      {
        id: 'task-2',
        title: 'Second task',
      },
    ]);

    const result = await service.getAllTasks('org-1', 'project-1');

    expect(result).toEqual([
      {
        id: 'task-1',
        title: 'First task',
      },
      {
        id: 'task-2',
        title: 'Second task',
      },
    ]);

    expect(prismaMock.project.findFirst).toHaveBeenCalledWith({
      where: {
        id: 'project-1',
        organizationId: 'org-1',
      },
      select: {
        id: true,
      },
    });

    expect(prismaMock.task.findMany).toHaveBeenCalled();
  });

  it('should throw NotFoundException if project does not exist', async () => {
    prismaMock.project.findFirst.mockResolvedValue(null);

    await expect(service.getAllTasks('org-1', 'project-1')).rejects.toThrow(
      NotFoundException,
    );

    expect(prismaMock.task.findMany).not.toHaveBeenCalled();
  });
});
